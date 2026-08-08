/**
 * Pipeline de ingesta de datos farmacológicos en vivo (sin DB, sin credenciales).
 *
 * Para cada genérico de la lista semilla consulta dos APIs públicas y gratuitas:
 *   - RxNorm (NIH)  → rxcui (rxnorm_id) + propiedades del concepto.
 *   - OpenFDA       → etiqueta del producto (indicaciones, warnings, adversos,
 *                     contraindicaciones, posología) + metadatos `openfda`.
 *
 * El resultado se normaliza al tipo `Drug` de `@medex/types` y se escribe en
 * `packages/db/data/drugs.seed.json` de forma idempotente (orden estable por
 * `generic_name`). Los fallos individuales se acumulan en
 * `packages/db/data/fetch-errors.json` sin abortar el pipeline.
 *
 * Uso:  pnpm --filter @medex/db fetch:drugs
 *       (el entorno requiere NODE_OPTIONS=--use-system-ca por el proxy TLS local)
 *
 * --------------------------------------------------------------------------
 * MEJORAS DE CALIDAD (esta iteración):
 *   - Matching mono-ingrediente en OpenFDA: pedimos varios labels (limit=5) y
 *     elegimos el que tenga un único principio activo igual al objetivo, para
 *     evitar productos COMBINADOS (p.ej. sitagliptina+metformina) que contaminan
 *     `drug_class`/`indications`. Si no hay mono, caemos al primero (flag combo).
 *   - Limpieza de texto: quitamos el prefijo numérico/encabezado de sección
 *     ("1 INDICATIONS AND USAGE …"), colapsamos espacios, recortamos a ~600
 *     chars y separamos en ítems por viñetas/saltos cuando aplica.
 *   - ATC + clase canónica vía RxClass (RxNav): rellenamos `atc_code` y, si
 *     OpenFDA no dio una clase mono confiable, usamos el className ATC.
 *   - Localización ES: `generic_name` se setea al nombre en español (Title Case)
 *     usando un mapa EN→ES; el inglés se conserva en `source_name_en`.
 *   - Localización de VÍAS de administración EN→ES (`ROUTE_ES_MAP`): los códigos
 *     de `openfda.route` (ORAL, INTRAVENOUS…) se traducen a español (Oral,
 *     Intravenosa…); los no mapeados caen a Title Case.
 *   - Heurística ATC anti-combinación: de las clases ATC ligadas al rxcui se
 *     EXCLUYEN las de productos combinados (className con "combination(s)") antes
 *     de elegir la más específica. Así metformina queda en A10BA (Biguanides) y
 *     no en A10BD (Combinations of oral blood glucose lowering drugs).
 *
 * NOTA HONESTA (estado actual de la localización):
 *   El texto libre de `indications` / `contraindications` / `adverse_effects`
 *   SIGUE EN INGLÉS porque proviene literalmente de las etiquetas de OpenFDA (US).
 *   Traducirlo a español requiere una pasada de traducción aparte (p.ej. Claude
 *   API) que NO forma parte de este pipeline de ingesta. Aquí sólo se localizan
 *   los campos enumerables/cerrados: `generic_name` y `route_of_administration`.
 *
 * TODO (pendientes — no son APIs en vivo, sino descargas/datasets):
 *   - WHO Essential Medicines List: marcaría `is_essential_who=true`. Por ahora
 *     todos los fármacos quedan con `is_essential_who=false`.
 *   - DIGEMID (Perú): aportaría `digemid_id` y nombres comerciales PE. Pendiente.
 * --------------------------------------------------------------------------
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AdverseEffect, Drug } from "@medex/types";

// --- Configuración ----------------------------------------------------------

/** Base de la API RxNorm (NIH). Sin key. */
const RXNORM_BASE = "https://rxnav.nlm.nih.gov/REST";

/** Base de la API OpenFDA Drug Labels. Key opcional vía OPENFDA_API_KEY. */
const OPENFDA_LABEL_URL = "https://api.fda.gov/drug/label.json";

/** Endpoint RxClass (RxNav) para clases por rxcui, filtrado a ATC. */
const RXCLASS_BY_RXCUI_URL = "https://rxnav.nlm.nih.gov/REST/rxclass/class/byRxcui.json";

/** Nº de labels que pedimos a OpenFDA para elegir el mono-ingrediente. */
const OPENFDA_LABEL_LIMIT = 5;

/** Longitud máxima (chars) a la que recortamos cada fragmento de texto. */
const MAX_TEXT_LEN = 600;

/** Delay entre requests (ms) para respetar rate limits de ambas APIs. */
const REQUEST_DELAY_MS = 350;

/** Máximo de intentos por request ante 429/5xx/errores de red. */
const MAX_RETRIES = 3;

/** Backoff base (ms); crece exponencialmente por intento. */
const BACKOFF_BASE_MS = 800;

/** Timeout por request (ms). */
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Lista semilla de genéricos (nombres en inglés — las APIs son en inglés).
 *
 * ~100 medicamentos esenciales comunes, agrupados por categoría terapéutica.
 * Los nombres van en inglés porque tanto RxNorm como OpenFDA indexan en inglés;
 * la localización a español la hace `localizeGenericName` con `GENERIC_ES_MAP`.
 * Sin duplicados (dedup adicional case-insensitive en `main`).
 */
const SEED_GENERICS: readonly string[] = [
  // --- Set base original (30) ---
  "Metformin",
  "Ibuprofen",
  "Warfarin",
  "Amoxicillin",
  "Acetaminophen",
  "Omeprazole",
  "Losartan",
  "Atorvastatin",
  "Sertraline",
  "Albuterol",
  "Aspirin",
  "Lisinopril",
  "Amlodipine",
  "Simvastatin",
  "Levothyroxine",
  "Azithromycin",
  "Ciprofloxacin",
  "Prednisone",
  "Furosemide",
  "Tramadol",
  "Clopidogrel",
  "Pantoprazole",
  "Diazepam",
  "Fluoxetine",
  "Insulin",
  "Enalapril",
  "Diclofenac",
  "Ceftriaxone",
  "Clarithromycin",
  "Propranolol",

  // --- Antibióticos / antimicrobianos ---
  "Doxycycline",
  "Cephalexin",
  "Metronidazole",
  "Clindamycin",
  "Nitrofurantoin",
  "Trimethoprim",
  "Penicillin",
  "Acyclovir",
  "Fluconazole",

  // --- Cardiovascular / anticoagulantes ---
  "Hydrochlorothiazide",
  "Metoprolol",
  "Atenolol",
  "Carvedilol",
  "Valsartan",
  "Spironolactone",
  "Digoxin",
  "Rivaroxaban",
  "Apixaban",
  "Amiodarone",

  // --- Endocrino / metabólico ---
  "Glyburide",
  "Glimepiride",
  "Prednisolone",
  "Hydrocortisone",
  "Allopurinol",

  // --- Respiratorio ---
  "Budesonide",
  "Fluticasone",
  "Montelukast",
  "Ipratropium",

  // --- Gastrointestinal ---
  "Famotidine",
  "Ondansetron",
  "Metoclopramide",
  "Loperamide",

  // --- SNC / psiquiatría / neurología ---
  "Paroxetine",
  "Escitalopram",
  "Citalopram",
  "Amitriptyline",
  "Risperidone",
  "Quetiapine",
  "Olanzapine",
  "Haloperidol",
  "Clonazepam",
  "Lorazepam",
  "Carbamazepine",
  "Valproate",
  "Lamotrigine",
  "Gabapentin",
  "Pregabalin",
  "Levetiracetam",

  // --- Analgésicos / opioides ---
  "Naproxen",
  "Ketorolac",
  "Morphine",
  "Codeine",

  // --- Antihistamínicos / corticoides / otros ---
  "Loratadine",
  "Cetirizine",
  "Dexamethasone",

  // --- Suplementos / hematología ---
  "Folic acid",
  "Vitamin D",
  "Ferrous sulfate",

  // --- Comunes adicionales (cardio/GI/endocrino/anti-infecciosos) ---
  "Ramipril",
  "Bisoprolol",
  "Rosuvastatin",
  "Hydralazine",
  "Captopril",
  "Esomeprazole",
  "Hyoscine",
  "Insulin glargine",
  "Gliclazide",
  "Mupirocin",
  "Cefuroxime",
  "Venlafaxine",

  // === Expansión ~150 (esta iteración): cubre huecos frecuentes ===
  // Los `ya` del prompt (Spironolactone, Hydralazine, Montelukast, Loratadine,
  // Cetirizine, Metronidazole, Levetiracetam, Pregabalin, Gabapentin, Clonazepam,
  // Morphine, Allopurinol, Levothyroxine, Dexamethasone, Prednisolone, Fluconazole,
  // Ranitidine→Famotidine ya, Ceftriaxone, etc.) NO se repiten aquí; el dedup
  // case-insensitive en `main` los filtraría igual.

  // --- Antibióticos / antimicrobianos ---
  "Cefadroxil",
  "Cefixime",
  "Cloxacillin",
  "Gentamicin",
  "Vancomycin",
  "Linezolid",
  "Meropenem",
  "Levofloxacin",
  "Norfloxacin",
  "Erythromycin",
  "Tetracycline",
  "Rifampicin",
  "Isoniazid",
  "Itraconazole",
  "Ketoconazole",
  "Nystatin",
  "Tinidazole",
  "Albendazole",
  "Mebendazole",
  "Ivermectin",
  "Amoxicillin/clavulanate",
  "Ampicillin",
  "Sulfamethoxazole",
  "Cefazolin",
  "Piperacillin",
  "Fosfomycin",

  // --- Cardiovascular / anticoagulantes ---
  "Verapamil",
  "Diltiazem",
  "Nifedipine",
  "Nebivolol",
  "Telmisartan",
  "Candesartan",
  "Irbesartan",
  "Perindopril",
  "Isosorbide mononitrate",
  "Isosorbide dinitrate",
  "Nitroglycerin",
  "Dabigatran",
  "Heparin",
  "Enoxaparin",
  "Nadolol",
  "Labetalol",
  "Doxazosin",
  "Prazosin",
  "Clonidine",
  "Methyldopa",
  "Ezetimibe",
  "Fenofibrate",
  "Gemfibrozil",
  "Indapamide",
  "Sotalol",
  "Felodipine",

  // --- Endocrino / metabólico ---
  "Glipizide",
  "Pioglitazone",
  "Sitagliptin",
  "Empagliflozin",
  "Dapagliflozin",
  "Liraglutide",
  "Methimazole",
  "Propylthiouracil",
  "Insulin lispro",
  "Insulin aspart",
  "Insulin detemir",
  "Calcitriol",
  "Alendronate",
  "Estradiol",
  "Testosterone",
  "Tamoxifen",
  "Finasteride",
  "Tamsulosin",
  "Sildenafil",

  // --- Respiratorio / alergia ---
  "Beclomethasone",
  "Mometasone",
  "Tiotropium",
  "Formoterol",
  "Salmeterol",
  "Desloratadine",
  "Fexofenadine",
  "Diphenhydramine",
  "Chlorpheniramine",
  "Theophylline",
  "Acetylcysteine",
  "Ambroxol",
  "Dextromethorphan",
  "Pseudoephedrine",

  // --- Gastrointestinal ---
  "Lansoprazole",
  "Domperidone",
  "Bisacodyl",
  "Lactulose",
  "Mesalazine",
  "Ranitidine",
  "Simethicone",
  "Sucralfate",
  "Senna",
  "Polyethylene glycol",

  // --- SNC / psiquiatría / neurología ---
  "Duloxetine",
  "Mirtazapine",
  "Bupropion",
  "Aripiprazole",
  "Lithium",
  "Topiramate",
  "Phenytoin",
  "Donepezil",
  "Memantine",
  "Zolpidem",
  "Alprazolam",
  "Trazodone",
  "Fluvoxamine",
  "Clozapine",
  "Phenobarbital",
  "Levodopa",
  "Pramipexole",
  "Baclofen",
  "Tizanidine",
  "Sumatriptan",

  // --- Dolor / reumatología / otros ---
  "Ketoprofen",
  "Meloxicam",
  "Celecoxib",
  "Etoricoxib",
  "Metamizole",
  "Fentanyl",
  "Colchicine",
  "Methotrexate",
  "Omega-3 fatty acids",
  "Oxycodone",
  "Hydromorphone",
  "Buprenorphine",
  "Piroxicam",
  "Indomethacin",
  "Tapentadol",
  "Hydroxychloroquine",
  "Azathioprine",
  "Sulfasalazine",
  "Leflunomide",

  // --- Oftalmología / dermatología / varios ---
  "Timolol",
  "Latanoprost",
  "Betamethasone",
  "Clotrimazole",
  "Terbinafine",
  "Permethrin",
  "Cyanocobalamin",
  "Thiamine",
  "Pyridoxine",
  "Magnesium",
  "Potassium chloride",
  "Calcium carbonate",
  "Tranexamic acid",

  // === Expansión ~250 → catálogo ~500 (WHO Essential Medicines List + fármacos
  //     comunes en LATAM). Nombres EN para RxNorm/OpenFDA. Sin duplicar los ya
  //     presentes arriba (el dedup case-insensitive de `main` igual protege). ===

  // --- Antiinfecciosos: betalactámicos / cefalosporinas ---
  "Cefotaxime",
  "Cefepime",
  "Cefaclor",
  "Ceftazidime",
  "Cefpodoxime",
  "Cefprozil",
  "Cefoxitin",
  "Ceftaroline",
  "Ampicillin/sulbactam",
  "Piperacillin/tazobactam",
  "Benzathine benzylpenicillin",
  "Benzylpenicillin",
  "Phenoxymethylpenicillin",
  "Dicloxacillin",
  "Flucloxacillin",
  "Imipenem",
  "Ertapenem",
  "Aztreonam",

  // --- Antiinfecciosos: aminoglucósidos / glucopéptidos / otros ---
  "Amikacin",
  "Tobramycin",
  "Neomycin",
  "Streptomycin",
  "Teicoplanin",
  "Daptomycin",
  "Colistin",
  "Chloramphenicol",
  "Tigecycline",
  "Minocycline",

  // --- Antiinfecciosos: macrólidos / quinolonas / sulfonamidas ---
  "Roxithromycin",
  "Spiramycin",
  "Moxifloxacin",
  "Ofloxacin",
  "Gatifloxacin",
  "Nalidixic acid",
  "Trimethoprim/sulfamethoxazole",
  "Sulfadiazine",
  "Dapsone",

  // --- Antituberculosos / antilepra ---
  "Ethambutol",
  "Pyrazinamide",
  "Rifabutin",
  "Rifapentine",
  "Cycloserine",
  "Bedaquiline",
  "Clofazimine",

  // --- Antivirales (herpes / influenza / VIH / hepatitis) ---
  "Valacyclovir",
  "Famciclovir",
  "Ganciclovir",
  "Valganciclovir",
  "Oseltamivir",
  "Zanamivir",
  "Ribavirin",
  "Tenofovir",
  "Emtricitabine",
  "Lamivudine",
  "Abacavir",
  "Zidovudine",
  "Efavirenz",
  "Nevirapine",
  "Dolutegravir",
  "Raltegravir",
  "Atazanavir",
  "Ritonavir",
  "Lopinavir",
  "Darunavir",
  "Sofosbuvir",
  "Daclatasvir",
  "Entecavir",

  // --- Antimaláricos / antiprotozoarios ---
  "Chloroquine",
  "Primaquine",
  "Artemether/lumefantrine",
  "Artesunate",
  "Mefloquine",
  "Quinine",
  "Proguanil",
  "Pyrimethamine",
  "Nitazoxanide",
  "Secnidazole",
  "Pentamidine",
  "Benznidazole",
  "Nifurtimox",

  // --- Antifúngicos ---
  "Amphotericin B",
  "Voriconazole",
  "Posaconazole",
  "Caspofungin",
  "Micafungin",
  "Griseofulvin",
  "Miconazole",

  // --- Antiparasitarios (helmintos) ---
  "Praziquantel",
  "Niclosamide",
  "Pyrantel",
  "Diethylcarbamazine",
  "Triclabendazole",
  "Levamisole",

  // --- Cardiovascular: antiarrítmicos / antianginosos / IC / inotrópicos ---
  "Adenosine",
  "Ivabradine",
  "Flecainide",
  "Propafenone",
  "Dronedarone",
  "Ranolazine",
  "Dobutamine",
  "Dopamine",
  "Norepinephrine",
  "Epinephrine",
  "Milrinone",
  "Vasopressin",

  // --- Cardiovascular: diuréticos / antihipertensivos / hipolipemiantes ---
  "Chlorthalidone",
  "Torasemide",
  "Bumetanide",
  "Eplerenone",
  "Amiloride",
  "Metolazone",
  "Moxonidine",
  "Terazosin",
  "Olmesartan",
  "Azilsartan",
  "Lacidipine",
  "Lercanidipine",
  "Lovastatin",
  "Pravastatin",
  "Pitavastatin",
  "Bezafibrate",
  "Ticagrelor",
  "Prasugrel",
  "Ticlopidine",
  "Cilostazol",
  "Acenocoumarol",
  "Fondaparinux",
  "Edoxaban",
  "Alteplase",
  "Streptokinase",

  // --- Endocrino / metabólico: diabetes ---
  "Insulin NPH",
  "Insulin regular",
  "Insulin degludec",
  "Canagliflozin",
  "Ertugliflozin",
  "Linagliptin",
  "Saxagliptin",
  "Vildagliptin",
  "Alogliptin",
  "Repaglinide",
  "Nateglinide",
  "Acarbose",
  "Rosiglitazone",
  "Dulaglutide",
  "Semaglutide",
  "Exenatide",

  // --- Endocrino: tiroides / hueso / hormonas / urología ---
  "Liothyronine",
  "Desmopressin",
  "Somatropin",
  "Octreotide",
  "Cabergoline",
  "Bromocriptine",
  "Anastrozole",
  "Letrozole",
  "Leuprolide",
  "Goserelin",
  "Bicalutamide",
  "Raloxifene",
  "Progesterone",
  "Medroxyprogesterone",
  "Norethisterone",
  "Levonorgestrel",
  "Ethinylestradiol",
  "Conjugated estrogens",
  "Cholecalciferol",
  "Ergocalciferol",
  "Risedronate",
  "Zoledronic acid",
  "Ibandronate",
  "Cinacalcet",
  "Fludrocortisone",

  // --- SNC: antipsicóticos / estabilizadores del ánimo ---
  "Fluphenazine",
  "Chlorpromazine",
  "Paliperidone",
  "Ziprasidone",
  "Amisulpride",
  "Sulpiride",
  "Levomepromazine",
  "Pimozide",
  "Valproic acid",
  "Divalproex",

  // --- SNC: antiepilépticos ---
  "Oxcarbazepine",
  "Lacosamide",
  "Vigabatrin",
  "Primidone",
  "Ethosuximide",
  "Zonisamide",
  "Perampanel",
  "Brivaracetam",

  // --- SNC: ansiolíticos / hipnóticos / antidepresivos ---
  "Midazolam",
  "Bromazepam",
  "Buspirone",
  "Imipramine",
  "Clomipramine",
  "Nortriptyline",
  "Desvenlafaxine",
  "Vortioxetine",
  "Agomelatine",
  "Eszopiclone",
  "Zopiclone",

  // --- SNC: parkinson / demencia / ELA / migraña / espasticidad ---
  "Levodopa/carbidopa",
  "Levodopa/benserazide",
  "Ropinirole",
  "Rotigotine",
  "Entacapone",
  "Rasagiline",
  "Selegiline",
  "Trihexyphenidyl",
  "Biperiden",
  "Rivastigmine",
  "Galantamine",
  "Riluzole",
  "Rizatriptan",
  "Zolmitriptan",
  "Ergotamine",
  "Flunarizine",
  "Dantrolene",

  // --- Respiratorio / alergia ---
  "Ciclesonide",
  "Sodium cromoglicate",
  "Roflumilast",
  "Aminophylline",
  "Carbocisteine",
  "Bromhexine",
  "Guaifenesin",
  "Ebastine",
  "Bilastine",
  "Levocetirizine",
  "Rupatadine",
  "Hydroxyzine",
  "Clemastine",
  "Cyproheptadine",
  "Ketotifen",

  // --- Gastrointestinal ---
  "Rabeprazole",
  "Dexlansoprazole",
  "Misoprostol",
  "Granisetron",
  "Palonosetron",
  "Aprepitant",
  "Hyoscine butylbromide",
  "Ursodeoxycholic acid",
  "Prochlorperazine",
  "Dimenhydrinate",
  "Meclizine",
  "Cinnarizine",
  "Trimebutine",
  "Mebeverine",
  "Rifaximin",
  "Racecadotril",
  "Bismuth subsalicylate",
  "Pancreatin",
  "Infliximab",
  "Adalimumab",

  // --- Analgésicos / AINE / reumatología / inmunosupresores ---
  "Dexketoprofen",
  "Nimesulide",
  "Tramadol/paracetamol",
  "Aceclofenac",
  "Flurbiprofen",
  "Tenoxicam",
  "Parecoxib",
  "Pethidine",
  "Methadone",
  "Naltrexone",
  "Naloxone",
  "Febuxostat",
  "Hydroxyurea",
  "Cyclosporine",
  "Tacrolimus",
  "Mycophenolate",
  "Penicillamine",

  // --- Corticoides ---
  "Triamcinolone",
  "Methylprednisolone",
  "Deflazacort",

  // --- Oftalmología / dermatología ---
  "Brimonidine",
  "Dorzolamide",
  "Brinzolamide",
  "Bimatoprost",
  "Travoprost",
  "Pilocarpine",
  "Tropicamide",
  "Fusidic acid",
  "Tretinoin",
  "Isotretinoin",
  "Adapalene",
  "Benzoyl peroxide",
  "Calcipotriol",
  "Tacalcitol",
  "Salicylic acid",
  "Calamine",
  "Podophyllotoxin",

  // --- Hematología / nutrición / electrolitos ---
  "Hydroxocobalamin",
  "Ferrous fumarate",
  "Ferric carboxymaltose",
  "Iron sucrose",
  "Epoetin",
  "Erythropoietin",
  "Darbepoetin",
  "Filgrastim",
  "Vitamin A",
  "Ascorbic acid",
  "Vitamin E",
  "Phytomenadione",
  "Riboflavin",
  "Niacin",
  "Zinc sulfate",
  "Magnesium sulfate",
  "Sodium bicarbonate",
  "Calcium gluconate",
  "Potassium citrate",
  "Oral rehydration salts",

  // --- Oncología básica (WHO EML) ---
  "Cyclophosphamide",
  "Cisplatin",
  "Carboplatin",
  "Oxaliplatin",
  "Doxorubicin",
  "Epirubicin",
  "5-Fluorouracil",
  "Capecitabine",
  "Gemcitabine",
  "Vincristine",
  "Vinblastine",
  "Paclitaxel",
  "Docetaxel",
  "Etoposide",
  "Bleomycin",
  "Cytarabine",
  "Mercaptopurine",
  "Imatinib",
  "Rituximab",
  "Trastuzumab",
  "Bevacizumab",
  "Leucovorin",

  // --- Anestesia / urgencias / varios ---
  "Propofol",
  "Ketamine",
  "Etomidate",
  "Thiopental",
  "Lidocaine",
  "Bupivacaine",
  "Ropivacaine",
  "Rocuronium",
  "Vecuronium",
  "Atracurium",
  "Succinylcholine",
  "Neostigmine",
  "Sugammadex",
  "Atropine",
  "Glycopyrronium",
  "Flumazenil",
  "Activated charcoal",
  "Protamine",
  "Mannitol",
  "Varenicline",
  "Disulfiram",

  // === Expansión ~400 → catálogo ~1000 (long tail clínico: oncología avanzada,
  //     inmunología/reumatología biológica, endocrino/urología, cardio/pulmonar,
  //     neuro/psiquiatría moderna, antiinfecciosos nuevos, GI/derma/oftalmo).
  //     Nombres EN para RxNorm/OpenFDA. Sin duplicar los ya presentes arriba
  //     (el dedup case-insensitive de `main` igual protege). ===

  // --- Oncología: hormonoterapia (mama / próstata) ---
  "Fulvestrant",
  "Exemestane",
  "Toremifene",
  "Flutamide",
  "Nilutamide",
  "Abiraterone",
  "Enzalutamide",
  "Apalutamide",
  "Darolutamide",
  "Degarelix",
  "Triptorelin",
  "Histrelin",
  "Estramustine",

  // --- Oncología: inhibidores de tirosina quinasa / dirigidos orales ---
  "Sunitinib",
  "Sorafenib",
  "Pazopanib",
  "Regorafenib",
  "Cabozantinib",
  "Lenvatinib",
  "Axitinib",
  "Vandetanib",
  "Erlotinib",
  "Gefitinib",
  "Afatinib",
  "Osimertinib",
  "Lapatinib",
  "Nilotinib",
  "Dasatinib",
  "Bosutinib",
  "Ponatinib",
  "Ruxolitinib",
  "Ibrutinib",
  "Acalabrutinib",
  "Venetoclax",
  "Vemurafenib",
  "Dabrafenib",
  "Trametinib",
  "Cobimetinib",
  "Crizotinib",
  "Alectinib",
  "Ceritinib",
  "Palbociclib",
  "Ribociclib",
  "Abemaciclib",
  "Olaparib",
  "Niraparib",
  "Rucaparib",
  "Everolimus",
  "Temsirolimus",
  "Idelalisib",

  // --- Oncología: citotóxicos / inmunomoduladores / hematología ---
  "Lenalidomide",
  "Pomalidomide",
  "Thalidomide",
  "Bortezomib",
  "Carfilzomib",
  "Ixazomib",
  "Azacitidine",
  "Decitabine",
  "Fludarabine",
  "Cladribine",
  "Clofarabine",
  "Nelarabine",
  "Pentostatin",
  "Irinotecan",
  "Topotecan",
  "Pemetrexed",
  "Temozolomide",
  "Dacarbazine",
  "Procarbazine",
  "Ifosfamide",
  "Melphalan",
  "Chlorambucil",
  "Busulfan",
  "Bendamustine",
  "Carmustine",
  "Lomustine",
  "Mitomycin",
  "Mitoxantrone",
  "Idarubicin",
  "Daunorubicin",
  "Vinorelbine",
  "Vindesine",
  "Asparaginase",
  "Pegaspargase",
  "Dactinomycin",
  "Streptozocin",
  "Tioguanine",
  "Tegafur",
  "Raltitrexed",
  "Trifluridine/tipiracil",
  "Eribulin",
  "Cabazitaxel",
  "Trabectedin",
  "Arsenic trioxide",

  // --- Oncología: anticuerpos monoclonales / inmunoterapia ---
  "Cetuximab",
  "Panitumumab",
  "Pertuzumab",
  "Ado-trastuzumab emtansine",
  "Nivolumab",
  "Pembrolizumab",
  "Atezolizumab",
  "Durvalumab",
  "Avelumab",
  "Ipilimumab",
  "Cemiplimab",
  "Ramucirumab",
  "Daratumumab",
  "Elotuzumab",
  "Obinutuzumab",
  "Ofatumumab",
  "Alemtuzumab",
  "Brentuximab vedotin",
  "Blinatumomab",
  "Polatuzumab vedotin",
  "Gemtuzumab ozogamicin",
  "Olaratumab",
  "Necitumumab",
  "Dinutuximab",

  // --- Oncología / hematología: soporte (factores, quelantes, antieméticos) ---
  "Pegfilgrastim",
  "Lenograstim",
  "Sargramostim",
  "Romiplostim",
  "Eltrombopag",
  "Avatrombopag",
  "Plerixafor",
  "Rasburicase",
  "Mesna",
  "Dexrazoxane",
  "Amifostine",
  "Deferoxamine",
  "Deferasirox",
  "Deferiprone",
  "Anagrelide",
  "Rolapitant",
  "Netupitant",
  "Fosaprepitant",

  // --- Inmunología / reumatología: biológicos y DMARD dirigidos ---
  "Etanercept",
  "Golimumab",
  "Certolizumab pegol",
  "Tocilizumab",
  "Sarilumab",
  "Abatacept",
  "Anakinra",
  "Canakinumab",
  "Ustekinumab",
  "Secukinumab",
  "Ixekizumab",
  "Brodalumab",
  "Guselkumab",
  "Risankizumab",
  "Tildrakizumab",
  "Vedolizumab",
  "Natalizumab",
  "Tofacitinib",
  "Baricitinib",
  "Upadacitinib",
  "Apremilast",
  "Belimumab",
  "Rilonacept",
  "Dupilumab",
  "Omalizumab",
  "Mepolizumab",
  "Reslizumab",
  "Benralizumab",
  "Eculizumab",
  "Ravulizumab",

  // --- Endocrino / metabólico / urología ---
  "Tirzepatide",
  "Lixisenatide",
  "Albiglutide",
  "Miglitol",
  "Bexagliflozin",
  "Tolvaptan",
  "Conivaptan",
  "Mifepristone",
  "Clomiphene",
  "Letrozole/ovulation",
  "Gonadorelin",
  "Ganirelix",
  "Cetrorelix",
  "Follitropin alfa",
  "Menotropin",
  "Choriogonadotropin alfa",
  "Dutasteride",
  "Alfuzosin",
  "Silodosin",
  "Solifenacin",
  "Darifenacin",
  "Tolterodine",
  "Fesoterodine",
  "Trospium",
  "Oxybutynin",
  "Mirabegron",
  "Vibegron",
  "Tadalafil",
  "Vardenafil",
  "Avanafil",
  "Alprostadil",
  "Flibanserin",
  "Vasopressin tannate",
  "Pasireotide",
  "Lanreotide",
  "Pegvisomant",
  "Metyrapone",
  "Ketoconazole topical",
  "Teriparatide",
  "Abaloparatide",
  "Romosozumab",
  "Denosumab",
  "Burosumab",
  "Calcitonin",
  "Pamidronate",
  "Etidronate",
  "Tiludronate",
  "Sevelamer",
  "Lanthanum carbonate",
  "Patiromer",
  "Sodium zirconium cyclosilicate",
  "Etelcalcetide",
  "Paricalcitol",
  "Doxercalciferol",

  // --- Cardio / pulmonar (hipertensión pulmonar, fibrosis, antiarrítmicos) ---
  "Sacubitril/valsartan",
  "Macitentan",
  "Bosentan",
  "Ambrisentan",
  "Riociguat",
  "Selexipag",
  "Treprostinil",
  "Epoprostenol",
  "Iloprost",
  "Nintedanib",
  "Pirfenidone",
  "Mexiletine",
  "Disopyramide",
  "Quinidine",
  "Procainamide",
  "Aliskiren",
  "Vericiguat",
  "Mavacamten",
  "Inclisiran",
  "Evolocumab",
  "Alirocumab",
  "Bempedoic acid",
  "Lomitapide",
  "Mipomersen",
  "Icosapent ethyl",
  "Colesevelam",
  "Colestipol",
  "Cholestyramine",
  "Nesiritide",
  "Levosimendan",
  "Tezosentan",
  "Droxidopa",
  "Midodrine",
  "Phenylephrine",
  "Ephedrine",
  "Isoprenaline",

  // --- Neuro / psiquiatría moderna ---
  "Cariprazine",
  "Brexpiprazole",
  "Lurasidone",
  "Asenapine",
  "Iloperidone",
  "Lumateperone",
  "Pimavanserin",
  "Cannabidiol",
  "Nabiximols",
  "Tetrabenazine",
  "Deutetrabenazine",
  "Valbenazine",
  "Fingolimod",
  "Siponimod",
  "Ozanimod",
  "Ponesimod",
  "Dimethyl fumarate",
  "Diroximel fumarate",
  "Teriflunomide",
  "Ocrelizumab",
  "Glatiramer acetate",
  "Interferon beta-1a",
  "Interferon beta-1b",
  "Peginterferon beta-1a",
  "Edaravone",
  "Nusinersen",
  "Risdiplam",
  "Onasemnogene abeparvovec",
  "Erenumab",
  "Galcanezumab",
  "Fremanezumab",
  "Eptinezumab",
  "Lasmiditan",
  "Ubrogepant",
  "Rimegepant",
  "Atogepant",
  "Solriamfetol",
  "Pitolisant",
  "Modafinil",
  "Armodafinil",
  "Methylphenidate",
  "Dexmethylphenidate",
  "Lisdexamfetamine",
  "Atomoxetine",
  "Guanfacine",
  "Viloxazine",
  "Esketamine",
  "Brexanolone",
  "Zuranolone",
  "Safinamide",
  "Opicapone",
  "Istradefylline",
  "Apomorphine",
  "Amantadine",
  "Tasimelteon",
  "Ramelteon",
  "Suvorexant",
  "Lemborexant",
  "Daridorexant",
  "Gabapentin enacarbil",
  "Cenobamate",
  "Stiripentol",
  "Fenfluramine",
  "Rufinamide",
  "Felbamate",
  "Tiagabine",
  "Cannabidiol seizures",

  // --- Antiinfecciosos: nuevos betalactámicos/combos, fluoroquinolonas, tetra ---
  "Ceftolozane/tazobactam",
  "Ceftazidime/avibactam",
  "Meropenem/vaborbactam",
  "Imipenem/cilastatin/relebactam",
  "Cefiderocol",
  "Ceftobiprole",
  "Delafloxacin",
  "Omadacycline",
  "Eravacycline",
  "Sarecycline",
  "Plazomicin",
  "Lefamulin",
  "Oritavancin",
  "Dalbavancin",
  "Telavancin",
  "Tedizolid",
  "Fidaxomicin",
  "Rezafungin",

  // --- Antivirales: CMV, COVID, influenza, hepatitis, VIH nuevos ---
  "Letermovir",
  "Maribavir",
  "Cidofovir",
  "Foscarnet",
  "Remdesivir",
  "Molnupiravir",
  "Nirmatrelvir/ritonavir",
  "Baloxavir marboxil",
  "Peramivir",
  "Tecovirimat",
  "Bictegravir",
  "Cabotegravir",
  "Rilpivirine",
  "Etravirine",
  "Doravirine",
  "Maraviroc",
  "Enfuvirtide",
  "Fostemsavir",
  "Ibalizumab",
  "Lenacapavir",
  "Tenofovir alafenamide",
  "Cobicistat",
  "Elvitegravir",
  "Velpatasvir",
  "Ledipasvir",
  "Glecaprevir/pibrentasvir",
  "Elbasvir/grazoprevir",
  "Tenofovir/emtricitabine",

  // --- Antifúngicos / antiprotozoarios nuevos ---
  "Isavuconazole",
  "Anidulafungin",
  "Tafenoquine",
  "Fexinidazole",
  "Miltefosine",
  "Eflornithine",
  "Ibrexafungerp",
  "Oteseconazole",
  "Fosmanogepix",

  // --- GI: EII biológicos / hepatología / motilidad / estreñimiento ---
  "Linaclotide",
  "Plecanatide",
  "Lubiprostone",
  "Prucalopride",
  "Tegaserod",
  "Naloxegol",
  "Methylnaltrexone",
  "Naldemedine",
  "Eluxadoline",
  "Alosetron",
  "Vonoprazan",
  "Obeticholic acid",
  "Elafibranor",
  "Resmetirom",
  "Rifamycin SV",
  "Crofelemer",
  "Teduglutide",
  "Velaglucerase alfa",

  // --- Dermatología avanzada / alérgenos / otros ---
  "Tralokinumab",
  "Crisaborole",
  "Ruxolitinib cream",
  "Roflumilast cream",
  "Tapinarof",
  "Deucravacitinib",
  "Spesolimab",
  "Bimekizumab",
  "Pimecrolimus",
  "Tacrolimus ointment",
  "Ivermectin topical",
  "Metronidazole topical",
  "Azelaic acid",
  "Dapsone topical",
  "Clindamycin topical",
  "Erythromycin topical",
  "Mupirocin nasal",
  "Imiquimod",
  "Ingenol mebutate",
  "Fluorouracil topical",
  "Hydroquinone",
  "Eflornithine cream",
  "Minoxidil",
  "Spironolactone topical",
  "Calcineurin",

  // --- Oftalmología / otros ---
  "Netarsudil",
  "Latanoprostene bunod",
  "Cyclosporine ophthalmic",
  "Lifitegrast",
  "Ranibizumab",
  "Aflibercept",
  "Brolucizumab",
  "Faricimab",
  "Pegaptanib",
  "Verteporfin",
  "Ocriplasmin",
  "Difluprednate",
  "Loteprednol",
  "Nepafenac",
  "Bromfenac",
  "Ketorolac ophthalmic",
  "Olopatadine",
  "Cromolyn ophthalmic",
  "Besifloxacin",
  "Gatifloxacin ophthalmic",

  // --- Hematología / coagulación / enfermedades raras ---
  "Caplacizumab",
  "Emicizumab",
  "Andexanet alfa",
  "Idarucizumab",
  "Antithrombin",
  "Eptifibatide",
  "Tirofiban",
  "Abciximab",
  "Reteplase",
  "Tenecteplase",
  "Urokinase",
  "Defibrotide",
  "Lusutrombopag",
  "Voxelotor",
  "Crizanlizumab",
  "Luspatercept",
  "Betibeglogene",
  "Migalastat",
  "Agalsidase beta",
  "Imiglucerase",
  "Taliglucerase alfa",
  "Eliglustat",
  "Miglustat",
  "Sebelipase alfa",
  "Alglucosidase alfa",
  "Avalglucosidase alfa",
  "Laronidase",
  "Idursulfase",
  "Galsulfase",
  "Elosulfase alfa",
  "Vestronidase alfa",
  "Cerliponase alfa",
  "Asfotase alfa",
  "Pegvaliase",
  "Sapropterin",
  "Nitisinone",
  "Carglumic acid",
  "Betaine",
  "Sodium phenylbutyrate",
  "Glycerol phenylbutyrate",
  "Elexacaftor/tezacaftor/ivacaftor",
  "Ivacaftor",
  "Lumacaftor/ivacaftor",
  "Tezacaftor/ivacaftor",
  "Dornase alfa",
  "Mannitol inhaled",
  "Hypertonic saline",

  // --- Vacunas/inmunoglobulinas frecuentes y misceláneos clínicos ---
  "Palivizumab",
  "Nirsevimab",
  "Bezlotoxumab",
  "Raxibacumab",
  "Obiltoxaximab",
  "Tixagevimab/cilgavimab",
  "Sotrovimab",
  "Bamlanivimab",
  "Casirivimab/imdevimab",
  "Sugemalimab",
  "Tezepelumab",
  "Lebrikizumab",
  "Nemolizumab",
] as const;

/**
 * Mapa de localización EN→ES de los genéricos (DCI en español, Title Case).
 *
 * Cubre el set semilla. Los nombres siguen la Denominación Común Internacional
 * en español (recomendada por OMS/AEMPS); destacan los que difieren de un simple
 * sufijo: Acetaminophen→Paracetamol y Albuterol→Salbutamol (mismos fármacos,
 * nombre distinto en farmacopea ES). Si un genérico no está aquí, se deja el
 * inglés en Title Case (ver `localizeGenericName`).
 */
const GENERIC_ES_MAP: Readonly<Record<string, string>> = {
  metformin: "Metformina",
  ibuprofen: "Ibuprofeno",
  warfarin: "Warfarina",
  amoxicillin: "Amoxicilina",
  acetaminophen: "Paracetamol",
  omeprazole: "Omeprazol",
  losartan: "Losartán",
  atorvastatin: "Atorvastatina",
  sertraline: "Sertralina",
  albuterol: "Salbutamol",
  aspirin: "Aspirina",
  lisinopril: "Lisinopril",
  amlodipine: "Amlodipino",
  simvastatin: "Simvastatina",
  levothyroxine: "Levotiroxina",
  azithromycin: "Azitromicina",
  ciprofloxacin: "Ciprofloxacino",
  prednisone: "Prednisona",
  furosemide: "Furosemida",
  tramadol: "Tramadol",
  clopidogrel: "Clopidogrel",
  pantoprazole: "Pantoprazol",
  diazepam: "Diazepam",
  fluoxetine: "Fluoxetina",
  insulin: "Insulina",
  enalapril: "Enalapril",
  diclofenac: "Diclofenaco",
  ceftriaxone: "Ceftriaxona",
  clarithromycin: "Claritromicina",
  propranolol: "Propranolol",

  // --- Antibióticos / antimicrobianos ---
  doxycycline: "Doxiciclina",
  cephalexin: "Cefalexina",
  metronidazole: "Metronidazol",
  clindamycin: "Clindamicina",
  nitrofurantoin: "Nitrofurantoína",
  trimethoprim: "Trimetoprima",
  penicillin: "Penicilina",
  acyclovir: "Aciclovir",
  fluconazole: "Fluconazol",
  cefuroxime: "Cefuroxima",
  mupirocin: "Mupirocina",

  // --- Cardiovascular / anticoagulantes ---
  hydrochlorothiazide: "Hidroclorotiazida",
  metoprolol: "Metoprolol",
  atenolol: "Atenolol",
  carvedilol: "Carvedilol",
  valsartan: "Valsartán",
  spironolactone: "Espironolactona",
  digoxin: "Digoxina",
  rivaroxaban: "Rivaroxabán",
  apixaban: "Apixabán",
  amiodarone: "Amiodarona",
  ramipril: "Ramipril",
  bisoprolol: "Bisoprolol",
  rosuvastatin: "Rosuvastatina",
  hydralazine: "Hidralazina",
  captopril: "Captopril",

  // --- Endocrino / metabólico ---
  glyburide: "Glibenclamida", // glyburide = glibenclamide (DCI ES)
  glimepiride: "Glimepirida",
  prednisolone: "Prednisolona",
  hydrocortisone: "Hidrocortisona",
  allopurinol: "Alopurinol",
  gliclazide: "Gliclazida",
  "insulin glargine": "Insulina Glargina",

  // --- Respiratorio ---
  budesonide: "Budesonida",
  fluticasone: "Fluticasona",
  montelukast: "Montelukast",
  ipratropium: "Ipratropio",

  // --- Gastrointestinal ---
  famotidine: "Famotidina",
  ondansetron: "Ondansetrón",
  metoclopramide: "Metoclopramida",
  loperamide: "Loperamida",
  esomeprazole: "Esomeprazol",
  hyoscine: "Hioscina",

  // --- SNC / psiquiatría / neurología ---
  paroxetine: "Paroxetina",
  escitalopram: "Escitalopram",
  citalopram: "Citalopram",
  amitriptyline: "Amitriptilina",
  risperidone: "Risperidona",
  quetiapine: "Quetiapina",
  olanzapine: "Olanzapina",
  haloperidol: "Haloperidol",
  clonazepam: "Clonazepam",
  lorazepam: "Lorazepam",
  carbamazepine: "Carbamazepina",
  valproate: "Valproato",
  lamotrigine: "Lamotrigina",
  gabapentin: "Gabapentina",
  pregabalin: "Pregabalina",
  levetiracetam: "Levetiracetam",
  venlafaxine: "Venlafaxina",

  // --- Analgésicos / opioides ---
  naproxen: "Naproxeno",
  ketorolac: "Ketorolaco",
  morphine: "Morfina",
  codeine: "Codeína",

  // --- Antihistamínicos / corticoides ---
  loratadine: "Loratadina",
  cetirizine: "Cetirizina",
  dexamethasone: "Dexametasona",

  // --- Suplementos / hematología ---
  "folic acid": "Ácido Fólico",
  "vitamin d": "Vitamina D",
  "ferrous sulfate": "Sulfato Ferroso",

  // === Expansión ~150 — DCI en español (Title Case). Los sin entrada caen a
  //     Title Case del inglés vía `localizeGenericName`. ===

  // --- Antibióticos / antimicrobianos ---
  cefadroxil: "Cefadroxilo",
  cefixime: "Cefixima",
  cloxacillin: "Cloxacilina",
  gentamicin: "Gentamicina",
  vancomycin: "Vancomicina",
  linezolid: "Linezolid",
  meropenem: "Meropenem",
  levofloxacin: "Levofloxacino",
  norfloxacin: "Norfloxacino",
  erythromycin: "Eritromicina",
  tetracycline: "Tetraciclina",
  rifampicin: "Rifampicina",
  isoniazid: "Isoniazida",
  itraconazole: "Itraconazol",
  ketoconazole: "Ketoconazol",
  nystatin: "Nistatina",
  tinidazole: "Tinidazol",
  albendazole: "Albendazol",
  mebendazole: "Mebendazol",
  ivermectin: "Ivermectina",
  "amoxicillin/clavulanate": "Amoxicilina/Ácido Clavulánico",
  ampicillin: "Ampicilina",
  sulfamethoxazole: "Sulfametoxazol",
  cefazolin: "Cefazolina",
  piperacillin: "Piperacilina",
  fosfomycin: "Fosfomicina",

  // --- Cardiovascular / anticoagulantes ---
  verapamil: "Verapamilo",
  diltiazem: "Diltiazem",
  nifedipine: "Nifedipino",
  nebivolol: "Nebivolol",
  telmisartan: "Telmisartán",
  candesartan: "Candesartán",
  irbesartan: "Irbesartán",
  perindopril: "Perindopril",
  "isosorbide mononitrate": "Mononitrato De Isosorbida",
  "isosorbide dinitrate": "Dinitrato De Isosorbida",
  nitroglycerin: "Nitroglicerina",
  dabigatran: "Dabigatrán",
  heparin: "Heparina",
  enoxaparin: "Enoxaparina",
  nadolol: "Nadolol",
  labetalol: "Labetalol",
  doxazosin: "Doxazosina",
  prazosin: "Prazosina",
  clonidine: "Clonidina",
  methyldopa: "Metildopa",
  ezetimibe: "Ezetimiba",
  fenofibrate: "Fenofibrato",
  gemfibrozil: "Gemfibrozilo",
  indapamide: "Indapamida",
  sotalol: "Sotalol",
  felodipine: "Felodipino",

  // --- Endocrino / metabólico ---
  glipizide: "Glipizida",
  pioglitazone: "Pioglitazona",
  sitagliptin: "Sitagliptina",
  empagliflozin: "Empagliflozina",
  dapagliflozin: "Dapagliflozina",
  liraglutide: "Liraglutida",
  methimazole: "Tiamazol", // methimazole = tiamazol (DCI ES/AEMPS)
  propylthiouracil: "Propiltiouracilo",
  "insulin lispro": "Insulina Lispro",
  "insulin aspart": "Insulina Aspart",
  "insulin detemir": "Insulina Detemir",
  calcitriol: "Calcitriol",
  alendronate: "Alendronato",
  estradiol: "Estradiol",
  testosterone: "Testosterona",
  tamoxifen: "Tamoxifeno",
  finasteride: "Finasterida",
  tamsulosin: "Tamsulosina",
  sildenafil: "Sildenafilo",

  // --- Respiratorio / alergia ---
  beclomethasone: "Beclometasona",
  mometasone: "Mometasona",
  tiotropium: "Tiotropio",
  formoterol: "Formoterol",
  salmeterol: "Salmeterol",
  desloratadine: "Desloratadina",
  fexofenadine: "Fexofenadina",
  diphenhydramine: "Difenhidramina",
  chlorpheniramine: "Clorfenamina",
  theophylline: "Teofilina",
  acetylcysteine: "Acetilcisteína",
  ambroxol: "Ambroxol",
  dextromethorphan: "Dextrometorfano",
  pseudoephedrine: "Pseudoefedrina",

  // --- Gastrointestinal ---
  lansoprazole: "Lansoprazol",
  domperidone: "Domperidona",
  bisacodyl: "Bisacodilo",
  lactulose: "Lactulosa",
  mesalazine: "Mesalazina",
  ranitidine: "Ranitidina",
  simethicone: "Simeticona",
  sucralfate: "Sucralfato",
  senna: "Sen",
  "polyethylene glycol": "Macrogol",

  // --- SNC / psiquiatría / neurología ---
  duloxetine: "Duloxetina",
  mirtazapine: "Mirtazapina",
  bupropion: "Bupropión",
  aripiprazole: "Aripiprazol",
  lithium: "Litio",
  topiramate: "Topiramato",
  phenytoin: "Fenitoína",
  donepezil: "Donepezilo",
  memantine: "Memantina",
  zolpidem: "Zolpidem",
  alprazolam: "Alprazolam",
  trazodone: "Trazodona",
  fluvoxamine: "Fluvoxamina",
  clozapine: "Clozapina",
  phenobarbital: "Fenobarbital",
  levodopa: "Levodopa",
  pramipexole: "Pramipexol",
  baclofen: "Baclofeno",
  tizanidine: "Tizanidina",
  sumatriptan: "Sumatriptán",

  // --- Dolor / reumatología / otros ---
  ketoprofen: "Ketoprofeno",
  meloxicam: "Meloxicam",
  celecoxib: "Celecoxib",
  etoricoxib: "Etoricoxib",
  metamizole: "Metamizol",
  fentanyl: "Fentanilo",
  colchicine: "Colchicina",
  methotrexate: "Metotrexato",
  "omega-3 fatty acids": "Ácidos Grasos Omega-3",
  oxycodone: "Oxicodona",
  hydromorphone: "Hidromorfona",
  buprenorphine: "Buprenorfina",
  piroxicam: "Piroxicam",
  indomethacin: "Indometacina",
  tapentadol: "Tapentadol",
  hydroxychloroquine: "Hidroxicloroquina",
  azathioprine: "Azatioprina",
  sulfasalazine: "Sulfasalazina",
  leflunomide: "Leflunomida",

  // --- Oftalmología / dermatología / varios ---
  timolol: "Timolol",
  latanoprost: "Latanoprost",
  betamethasone: "Betametasona",
  clotrimazole: "Clotrimazol",
  terbinafine: "Terbinafina",
  permethrin: "Permetrina",
  cyanocobalamin: "Cianocobalamina",
  thiamine: "Tiamina",
  pyridoxine: "Piridoxina",
  magnesium: "Magnesio",
  "potassium chloride": "Cloruro De Potasio",
  "calcium carbonate": "Carbonato De Calcio",
  "tranexamic acid": "Ácido Tranexámico",

  // === Expansión ~250 → catálogo ~500 (WHO EML + comunes LATAM). DCI ES. ===
  // Las claves son el nombre de la semilla en minúsculas; los sin entrada caen
  // a Title Case del inglés (ver `localizeGenericName`).

  // --- Antiinfecciosos: betalactámicos / cefalosporinas ---
  cefotaxime: "Cefotaxima",
  cefepime: "Cefepima",
  cefaclor: "Cefaclor",
  ceftazidime: "Ceftazidima",
  cefpodoxime: "Cefpodoxima",
  cefprozil: "Cefprozilo",
  cefoxitin: "Cefoxitina",
  ceftaroline: "Ceftarolina",
  "ampicillin/sulbactam": "Ampicilina/Sulbactam",
  "piperacillin/tazobactam": "Piperacilina/Tazobactam",
  "benzathine benzylpenicillin": "Penicilina G Benzatínica",
  benzylpenicillin: "Penicilina G",
  phenoxymethylpenicillin: "Penicilina V",
  dicloxacillin: "Dicloxacilina",
  flucloxacillin: "Flucloxacilina",
  imipenem: "Imipenem",
  ertapenem: "Ertapenem",
  aztreonam: "Aztreonam",

  // --- Antiinfecciosos: aminoglucósidos / glucopéptidos / otros ---
  amikacin: "Amikacina",
  tobramycin: "Tobramicina",
  neomycin: "Neomicina",
  streptomycin: "Estreptomicina",
  teicoplanin: "Teicoplanina",
  daptomycin: "Daptomicina",
  colistin: "Colistina",
  chloramphenicol: "Cloranfenicol",
  tigecycline: "Tigeciclina",
  minocycline: "Minociclina",

  // --- Antiinfecciosos: macrólidos / quinolonas / sulfonamidas ---
  roxithromycin: "Roxitromicina",
  spiramycin: "Espiramicina",
  moxifloxacin: "Moxifloxacino",
  ofloxacin: "Ofloxacino",
  gatifloxacin: "Gatifloxacino",
  "nalidixic acid": "Ácido Nalidíxico",
  "trimethoprim/sulfamethoxazole": "Trimetoprima/Sulfametoxazol",
  sulfadiazine: "Sulfadiazina",
  dapsone: "Dapsona",

  // --- Antituberculosos / antilepra ---
  ethambutol: "Etambutol",
  pyrazinamide: "Pirazinamida",
  rifabutin: "Rifabutina",
  rifapentine: "Rifapentina",
  cycloserine: "Cicloserina",
  bedaquiline: "Bedaquilina",
  clofazimine: "Clofazimina",

  // --- Antivirales (herpes / influenza / VIH / hepatitis) ---
  valacyclovir: "Valaciclovir",
  famciclovir: "Famciclovir",
  ganciclovir: "Ganciclovir",
  valganciclovir: "Valganciclovir",
  oseltamivir: "Oseltamivir",
  zanamivir: "Zanamivir",
  ribavirin: "Ribavirina",
  tenofovir: "Tenofovir",
  emtricitabine: "Emtricitabina",
  lamivudine: "Lamivudina",
  abacavir: "Abacavir",
  zidovudine: "Zidovudina",
  efavirenz: "Efavirenz",
  nevirapine: "Nevirapina",
  dolutegravir: "Dolutegravir",
  raltegravir: "Raltegravir",
  atazanavir: "Atazanavir",
  ritonavir: "Ritonavir",
  lopinavir: "Lopinavir",
  darunavir: "Darunavir",
  sofosbuvir: "Sofosbuvir",
  daclatasvir: "Daclatasvir",
  entecavir: "Entecavir",

  // --- Antimaláricos / antiprotozoarios ---
  chloroquine: "Cloroquina",
  primaquine: "Primaquina",
  "artemether/lumefantrine": "Arteméter/Lumefantrina",
  artesunate: "Artesunato",
  mefloquine: "Mefloquina",
  quinine: "Quinina",
  proguanil: "Proguanil",
  pyrimethamine: "Pirimetamina",
  nitazoxanide: "Nitazoxanida",
  secnidazole: "Secnidazol",
  pentamidine: "Pentamidina",
  benznidazole: "Benznidazol",
  nifurtimox: "Nifurtimox",

  // --- Antifúngicos ---
  "amphotericin b": "Anfotericina B",
  voriconazole: "Voriconazol",
  posaconazole: "Posaconazol",
  caspofungin: "Caspofungina",
  micafungin: "Micafungina",
  griseofulvin: "Griseofulvina",
  miconazole: "Miconazol",

  // --- Antiparasitarios (helmintos) ---
  praziquantel: "Praziquantel",
  niclosamide: "Niclosamida",
  pyrantel: "Pirantel",
  diethylcarbamazine: "Dietilcarbamazina",
  triclabendazole: "Triclabendazol",
  levamisole: "Levamisol",

  // --- Cardiovascular: antiarrítmicos / antianginosos / IC ---
  adenosine: "Adenosina",
  ivabradine: "Ivabradina",
  flecainide: "Flecainida",
  propafenone: "Propafenona",
  dronedarone: "Dronedarona",
  ranolazine: "Ranolazina",
  dobutamine: "Dobutamina",
  dopamine: "Dopamina",
  norepinephrine: "Noradrenalina",
  epinephrine: "Adrenalina",
  milrinone: "Milrinona",
  vasopressin: "Vasopresina",

  // --- Cardiovascular: diuréticos / antihipertensivos / hipolipemiantes ---
  chlorthalidone: "Clortalidona",
  torasemide: "Torasemida",
  bumetanide: "Bumetanida",
  eplerenone: "Eplerenona",
  amiloride: "Amilorida",
  metolazone: "Metolazona",
  moxonidine: "Moxonidina",
  terazosin: "Terazosina",
  olmesartan: "Olmesartán",
  azilsartan: "Azilsartán",
  lacidipine: "Lacidipino",
  lercanidipine: "Lercanidipino",
  lovastatin: "Lovastatina",
  pravastatin: "Pravastatina",
  pitavastatin: "Pitavastatina",
  bezafibrate: "Bezafibrato",
  ticagrelor: "Ticagrelor",
  prasugrel: "Prasugrel",
  ticlopidine: "Ticlopidina",
  cilostazol: "Cilostazol",
  acenocoumarol: "Acenocumarol",
  fondaparinux: "Fondaparinux",
  edoxaban: "Edoxabán",
  alteplase: "Alteplasa",
  streptokinase: "Estreptoquinasa",

  // --- Endocrino / metabólico: diabetes ---
  "insulin nph": "Insulina NPH",
  "insulin regular": "Insulina Regular",
  "insulin degludec": "Insulina Degludec",
  canagliflozin: "Canagliflozina",
  ertugliflozin: "Ertugliflozina",
  linagliptin: "Linagliptina",
  saxagliptin: "Saxagliptina",
  vildagliptin: "Vildagliptina",
  alogliptin: "Alogliptina",
  repaglinide: "Repaglinida",
  nateglinide: "Nateglinida",
  acarbose: "Acarbosa",
  rosiglitazone: "Rosiglitazona",
  dulaglutide: "Dulaglutida",
  semaglutide: "Semaglutida",
  exenatide: "Exenatida",

  // --- Endocrino: tiroides / hueso / hormonas / urología ---
  liothyronine: "Liotironina",
  desmopressin: "Desmopresina",
  somatropin: "Somatropina",
  octreotide: "Octreótido",
  cabergoline: "Cabergolina",
  bromocriptine: "Bromocriptina",
  anastrozole: "Anastrozol",
  letrozole: "Letrozol",
  leuprolide: "Leuprorelina",
  goserelin: "Goserelina",
  bicalutamide: "Bicalutamida",
  raloxifene: "Raloxifeno",
  progesterone: "Progesterona",
  medroxyprogesterone: "Medroxiprogesterona",
  norethisterone: "Noretisterona",
  levonorgestrel: "Levonorgestrel",
  ethinylestradiol: "Etinilestradiol",
  "conjugated estrogens": "Estrógenos Conjugados",
  cholecalciferol: "Colecalciferol",
  ergocalciferol: "Ergocalciferol",
  risedronate: "Risedronato",
  "zoledronic acid": "Ácido Zoledrónico",
  ibandronate: "Ibandronato",
  cinacalcet: "Cinacalcet",
  fludrocortisone: "Fludrocortisona",

  // --- SNC: antipsicóticos / estabilizadores ---
  fluphenazine: "Flufenazina",
  chlorpromazine: "Clorpromazina",
  paliperidone: "Paliperidona",
  ziprasidone: "Ziprasidona",
  amisulpride: "Amisulprida",
  sulpiride: "Sulpirida",
  levomepromazine: "Levomepromazina",
  pimozide: "Pimozida",
  "valproic acid": "Ácido Valproico",
  divalproex: "Divalproato",

  // --- SNC: antiepilépticos ---
  oxcarbazepine: "Oxcarbazepina",
  lacosamide: "Lacosamida",
  vigabatrin: "Vigabatrina",
  primidone: "Primidona",
  ethosuximide: "Etosuximida",
  zonisamide: "Zonisamida",
  perampanel: "Perampanel",
  brivaracetam: "Brivaracetam",

  // --- SNC: ansiolíticos / hipnóticos / antidepresivos ---
  midazolam: "Midazolam",
  bromazepam: "Bromazepam",
  buspirone: "Buspirona",
  imipramine: "Imipramina",
  clomipramine: "Clomipramina",
  nortriptyline: "Nortriptilina",
  desvenlafaxine: "Desvenlafaxina",
  vortioxetine: "Vortioxetina",
  agomelatine: "Agomelatina",
  eszopiclone: "Eszopiclona",
  zopiclone: "Zopiclona",

  // --- SNC: parkinson / demencia / EM / migraña / espasticidad ---
  "levodopa/carbidopa": "Levodopa/Carbidopa",
  "levodopa/benserazide": "Levodopa/Benserazida",
  ropinirole: "Ropinirol",
  rotigotine: "Rotigotina",
  entacapone: "Entacapona",
  rasagiline: "Rasagilina",
  selegiline: "Selegilina",
  trihexyphenidyl: "Trihexifenidilo",
  biperiden: "Biperideno",
  rivastigmine: "Rivastigmina",
  galantamine: "Galantamina",
  riluzole: "Riluzol",
  rizatriptan: "Rizatriptán",
  zolmitriptan: "Zolmitriptán",
  ergotamine: "Ergotamina",
  flunarizine: "Flunarizina",
  dantrolene: "Dantroleno",

  // --- Respiratorio / alergia ---
  ciclesonide: "Ciclesonida",
  "sodium cromoglicate": "Cromoglicato De Sodio",
  roflumilast: "Roflumilast",
  aminophylline: "Aminofilina",
  carbocisteine: "Carbocisteína",
  bromhexine: "Bromhexina",
  guaifenesin: "Guaifenesina",
  ebastine: "Ebastina",
  bilastine: "Bilastina",
  levocetirizine: "Levocetirizina",
  rupatadine: "Rupatadina",
  hydroxyzine: "Hidroxicina",
  clemastine: "Clemastina",
  cyproheptadine: "Ciproheptadina",
  ketotifen: "Ketotifeno",

  // --- Gastrointestinal ---
  rabeprazole: "Rabeprazol",
  dexlansoprazole: "Dexlansoprazol",
  misoprostol: "Misoprostol",
  granisetron: "Granisetrón",
  palonosetron: "Palonosetrón",
  aprepitant: "Aprepitant",
  "hyoscine butylbromide": "Butilbromuro De Hioscina",
  "ursodeoxycholic acid": "Ácido Ursodesoxicólico",
  prochlorperazine: "Proclorperazina",
  dimenhydrinate: "Dimenhidrinato",
  meclizine: "Meclizina",
  cinnarizine: "Cinarizina",
  trimebutine: "Trimebutina",
  mebeverine: "Mebeverina",
  rifaximin: "Rifaximina",
  racecadotril: "Racecadotrilo",
  "bismuth subsalicylate": "Subsalicilato De Bismuto",
  pancreatin: "Pancreatina",
  infliximab: "Infliximab",
  adalimumab: "Adalimumab",

  // --- Analgésicos / AINE / reumatología / inmunosupresores ---
  dexketoprofen: "Dexketoprofeno",
  nimesulide: "Nimesulida",
  "tramadol/paracetamol": "Tramadol/Paracetamol",
  aceclofenac: "Aceclofenaco",
  flurbiprofen: "Flurbiprofeno",
  tenoxicam: "Tenoxicam",
  parecoxib: "Parecoxib",
  pethidine: "Petidina",
  methadone: "Metadona",
  naltrexone: "Naltrexona",
  naloxone: "Naloxona",
  febuxostat: "Febuxostat",
  hydroxyurea: "Hidroxiurea",
  cyclosporine: "Ciclosporina",
  tacrolimus: "Tacrolimus",
  mycophenolate: "Micofenolato",
  penicillamine: "Penicilamina",

  // --- Corticoides ---
  triamcinolone: "Triamcinolona",
  methylprednisolone: "Metilprednisolona",
  deflazacort: "Deflazacort",

  // --- Oftalmología / dermatología ---
  brimonidine: "Brimonidina",
  dorzolamide: "Dorzolamida",
  brinzolamide: "Brinzolamida",
  bimatoprost: "Bimatoprost",
  travoprost: "Travoprost",
  pilocarpine: "Pilocarpina",
  tropicamide: "Tropicamida",
  "fusidic acid": "Ácido Fusídico",
  tretinoin: "Tretinoína",
  isotretinoin: "Isotretinoína",
  adapalene: "Adapaleno",
  "benzoyl peroxide": "Peróxido De Benzoílo",
  calcipotriol: "Calcipotriol",
  tacalcitol: "Tacalcitol",
  "salicylic acid": "Ácido Salicílico",
  calamine: "Calamina",
  podophyllotoxin: "Podofilotoxina",

  // --- Hematología / nutrición / electrolitos ---
  hydroxocobalamin: "Hidroxocobalamina",
  "ferrous fumarate": "Fumarato Ferroso",
  "ferric carboxymaltose": "Carboximaltosa Férrica",
  "iron sucrose": "Hierro Sacarosa",
  epoetin: "Epoetina",
  erythropoietin: "Eritropoyetina",
  darbepoetin: "Darbepoetina",
  filgrastim: "Filgrastim",
  "vitamin a": "Vitamina A",
  "ascorbic acid": "Ácido Ascórbico",
  "vitamin e": "Vitamina E",
  phytomenadione: "Fitomenadiona",
  riboflavin: "Riboflavina",
  niacin: "Niacina",
  "zinc sulfate": "Sulfato De Zinc",
  "magnesium sulfate": "Sulfato De Magnesio",
  "sodium bicarbonate": "Bicarbonato De Sodio",
  "calcium gluconate": "Gluconato De Calcio",
  "potassium citrate": "Citrato De Potasio",
  "oral rehydration salts": "Sales De Rehidratación Oral",

  // --- Oncología básica (WHO EML) ---
  cyclophosphamide: "Ciclofosfamida",
  cisplatin: "Cisplatino",
  carboplatin: "Carboplatino",
  oxaliplatin: "Oxaliplatino",
  doxorubicin: "Doxorrubicina",
  epirubicin: "Epirrubicina",
  "5-fluorouracil": "5-Fluorouracilo",
  capecitabine: "Capecitabina",
  gemcitabine: "Gemcitabina",
  vincristine: "Vincristina",
  vinblastine: "Vinblastina",
  paclitaxel: "Paclitaxel",
  docetaxel: "Docetaxel",
  etoposide: "Etopósido",
  bleomycin: "Bleomicina",
  cytarabine: "Citarabina",
  mercaptopurine: "Mercaptopurina",
  imatinib: "Imatinib",
  rituximab: "Rituximab",
  trastuzumab: "Trastuzumab",
  bevacizumab: "Bevacizumab",
  leucovorin: "Leucovorina",

  // --- Anestesia / urgencias / varios ---
  propofol: "Propofol",
  ketamine: "Ketamina",
  etomidate: "Etomidato",
  thiopental: "Tiopental",
  lidocaine: "Lidocaína",
  bupivacaine: "Bupivacaína",
  ropivacaine: "Ropivacaína",
  rocuronium: "Rocuronio",
  vecuronium: "Vecuronio",
  atracurium: "Atracurio",
  succinylcholine: "Suxametonio",
  neostigmine: "Neostigmina",
  sugammadex: "Sugammadex",
  atropine: "Atropina",
  glycopyrronium: "Glicopirronio",
  flumazenil: "Flumazenil",
  "activated charcoal": "Carbón Activado",
  protamine: "Protamina",
  mannitol: "Manitol",
  varenicline: "Vareniclina",
  disulfiram: "Disulfiram",

  // === Expansión ~400 → catálogo ~1000. DCI en español (Title Case). Las claves
  //     son el nombre de la semilla en minúsculas; los sin entrada caen a Title
  //     Case del inglés (ver `localizeGenericName`). ===

  // --- Oncología: hormonoterapia ---
  fulvestrant: "Fulvestrant",
  exemestane: "Exemestano",
  toremifene: "Toremifeno",
  flutamide: "Flutamida",
  nilutamide: "Nilutamida",
  abiraterone: "Abiraterona",
  enzalutamide: "Enzalutamida",
  apalutamide: "Apalutamida",
  darolutamide: "Darolutamida",
  degarelix: "Degarelix",
  triptorelin: "Triptorelina",
  histrelin: "Histrelina",
  estramustine: "Estramustina",

  // --- Oncología: inhibidores de tirosina quinasa / dirigidos orales ---
  sunitinib: "Sunitinib",
  sorafenib: "Sorafenib",
  pazopanib: "Pazopanib",
  regorafenib: "Regorafenib",
  cabozantinib: "Cabozantinib",
  lenvatinib: "Lenvatinib",
  axitinib: "Axitinib",
  vandetanib: "Vandetanib",
  erlotinib: "Erlotinib",
  gefitinib: "Gefitinib",
  afatinib: "Afatinib",
  osimertinib: "Osimertinib",
  lapatinib: "Lapatinib",
  nilotinib: "Nilotinib",
  dasatinib: "Dasatinib",
  bosutinib: "Bosutinib",
  ponatinib: "Ponatinib",
  ruxolitinib: "Ruxolitinib",
  ibrutinib: "Ibrutinib",
  acalabrutinib: "Acalabrutinib",
  venetoclax: "Venetoclax",
  vemurafenib: "Vemurafenib",
  dabrafenib: "Dabrafenib",
  trametinib: "Trametinib",
  cobimetinib: "Cobimetinib",
  crizotinib: "Crizotinib",
  alectinib: "Alectinib",
  ceritinib: "Ceritinib",
  palbociclib: "Palbociclib",
  ribociclib: "Ribociclib",
  abemaciclib: "Abemaciclib",
  olaparib: "Olaparib",
  niraparib: "Niraparib",
  rucaparib: "Rucaparib",
  everolimus: "Everolimus",
  temsirolimus: "Temsirolimus",
  idelalisib: "Idelalisib",

  // --- Oncología: citotóxicos / inmunomoduladores / hematología ---
  lenalidomide: "Lenalidomida",
  pomalidomide: "Pomalidomida",
  thalidomide: "Talidomida",
  bortezomib: "Bortezomib",
  carfilzomib: "Carfilzomib",
  ixazomib: "Ixazomib",
  azacitidine: "Azacitidina",
  decitabine: "Decitabina",
  fludarabine: "Fludarabina",
  cladribine: "Cladribina",
  clofarabine: "Clofarabina",
  nelarabine: "Nelarabina",
  pentostatin: "Pentostatina",
  irinotecan: "Irinotecán",
  topotecan: "Topotecán",
  pemetrexed: "Pemetrexed",
  temozolomide: "Temozolomida",
  dacarbazine: "Dacarbazina",
  procarbazine: "Procarbazina",
  ifosfamide: "Ifosfamida",
  melphalan: "Melfalán",
  chlorambucil: "Clorambucilo",
  busulfan: "Busulfano",
  bendamustine: "Bendamustina",
  carmustine: "Carmustina",
  lomustine: "Lomustina",
  mitomycin: "Mitomicina",
  mitoxantrone: "Mitoxantrona",
  idarubicin: "Idarrubicina",
  daunorubicin: "Daunorrubicina",
  vinorelbine: "Vinorelbina",
  vindesine: "Vindesina",
  asparaginase: "Asparaginasa",
  pegaspargase: "Pegaspargasa",
  dactinomycin: "Dactinomicina",
  streptozocin: "Estreptozocina",
  tioguanine: "Tioguanina",
  tegafur: "Tegafur",
  raltitrexed: "Raltitrexed",
  "trifluridine/tipiracil": "Trifluridina/Tipiracilo",
  eribulin: "Eribulina",
  cabazitaxel: "Cabazitaxel",
  trabectedin: "Trabectedina",
  "arsenic trioxide": "Trióxido De Arsénico",

  // --- Oncología: anticuerpos monoclonales / inmunoterapia ---
  cetuximab: "Cetuximab",
  panitumumab: "Panitumumab",
  pertuzumab: "Pertuzumab",
  "ado-trastuzumab emtansine": "Trastuzumab Emtansina",
  nivolumab: "Nivolumab",
  pembrolizumab: "Pembrolizumab",
  atezolizumab: "Atezolizumab",
  durvalumab: "Durvalumab",
  avelumab: "Avelumab",
  ipilimumab: "Ipilimumab",
  cemiplimab: "Cemiplimab",
  ramucirumab: "Ramucirumab",
  daratumumab: "Daratumumab",
  elotuzumab: "Elotuzumab",
  obinutuzumab: "Obinutuzumab",
  ofatumumab: "Ofatumumab",
  alemtuzumab: "Alemtuzumab",
  "brentuximab vedotin": "Brentuximab Vedotina",
  blinatumomab: "Blinatumomab",
  "polatuzumab vedotin": "Polatuzumab Vedotina",
  "gemtuzumab ozogamicin": "Gemtuzumab Ozogamicina",
  olaratumab: "Olaratumab",
  necitumumab: "Necitumumab",
  dinutuximab: "Dinutuximab",

  // --- Oncología / hematología: soporte ---
  pegfilgrastim: "Pegfilgrastim",
  lenograstim: "Lenograstim",
  sargramostim: "Sargramostim",
  romiplostim: "Romiplostim",
  eltrombopag: "Eltrombopag",
  avatrombopag: "Avatrombopag",
  plerixafor: "Plerixafor",
  rasburicase: "Rasburicasa",
  mesna: "Mesna",
  dexrazoxane: "Dexrazoxano",
  amifostine: "Amifostina",
  deferoxamine: "Deferoxamina",
  deferasirox: "Deferasirox",
  deferiprone: "Deferiprona",
  anagrelide: "Anagrelida",
  rolapitant: "Rolapitant",
  netupitant: "Netupitant",
  fosaprepitant: "Fosaprepitant",

  // --- Inmunología / reumatología ---
  etanercept: "Etanercept",
  golimumab: "Golimumab",
  "certolizumab pegol": "Certolizumab Pegol",
  tocilizumab: "Tocilizumab",
  sarilumab: "Sarilumab",
  abatacept: "Abatacept",
  anakinra: "Anakinra",
  canakinumab: "Canakinumab",
  ustekinumab: "Ustekinumab",
  secukinumab: "Secukinumab",
  ixekizumab: "Ixekizumab",
  brodalumab: "Brodalumab",
  guselkumab: "Guselkumab",
  risankizumab: "Risankizumab",
  tildrakizumab: "Tildrakizumab",
  vedolizumab: "Vedolizumab",
  natalizumab: "Natalizumab",
  tofacitinib: "Tofacitinib",
  baricitinib: "Baricitinib",
  upadacitinib: "Upadacitinib",
  apremilast: "Apremilast",
  belimumab: "Belimumab",
  rilonacept: "Rilonacept",
  dupilumab: "Dupilumab",
  omalizumab: "Omalizumab",
  mepolizumab: "Mepolizumab",
  reslizumab: "Reslizumab",
  benralizumab: "Benralizumab",
  eculizumab: "Eculizumab",
  ravulizumab: "Ravulizumab",

  // --- Endocrino / metabólico / urología ---
  tirzepatide: "Tirzepatida",
  lixisenatide: "Lixisenatida",
  albiglutide: "Albiglutida",
  miglitol: "Miglitol",
  bexagliflozin: "Bexagliflozina",
  tolvaptan: "Tolvaptán",
  conivaptan: "Conivaptán",
  mifepristone: "Mifepristona",
  clomiphene: "Clomifeno",
  "letrozole/ovulation": "Letrozol",
  gonadorelin: "Gonadorelina",
  ganirelix: "Ganirelix",
  cetrorelix: "Cetrorelix",
  "follitropin alfa": "Folitropina Alfa",
  menotropin: "Menotropina",
  "choriogonadotropin alfa": "Coriogonadotropina Alfa",
  dutasteride: "Dutasterida",
  alfuzosin: "Alfuzosina",
  silodosin: "Silodosina",
  solifenacin: "Solifenacina",
  darifenacin: "Darifenacina",
  tolterodine: "Tolterodina",
  fesoterodine: "Fesoterodina",
  trospium: "Trospio",
  oxybutynin: "Oxibutinina",
  mirabegron: "Mirabegrón",
  vibegron: "Vibegrón",
  tadalafil: "Tadalafilo",
  vardenafil: "Vardenafilo",
  avanafil: "Avanafilo",
  alprostadil: "Alprostadilo",
  flibanserin: "Flibanserina",
  "vasopressin tannate": "Vasopresina Tanato",
  pasireotide: "Pasireótido",
  lanreotide: "Lanreótido",
  pegvisomant: "Pegvisomant",
  metyrapone: "Metirapona",
  "ketoconazole topical": "Ketoconazol Tópico",
  teriparatide: "Teriparatida",
  abaloparatide: "Abaloparatida",
  romosozumab: "Romosozumab",
  denosumab: "Denosumab",
  burosumab: "Burosumab",
  calcitonin: "Calcitonina",
  pamidronate: "Pamidronato",
  etidronate: "Etidronato",
  tiludronate: "Tiludronato",
  sevelamer: "Sevelámero",
  "lanthanum carbonate": "Carbonato De Lantano",
  patiromer: "Patiromer",
  "sodium zirconium cyclosilicate": "Ciclosilicato De Circonio Sódico",
  etelcalcetide: "Etelcalcetida",
  paricalcitol: "Paricalcitol",
  doxercalciferol: "Doxercalciferol",

  // --- Cardio / pulmonar ---
  "sacubitril/valsartan": "Sacubitrilo/Valsartán",
  macitentan: "Macitentán",
  bosentan: "Bosentán",
  ambrisentan: "Ambrisentán",
  riociguat: "Riociguat",
  selexipag: "Selexipag",
  treprostinil: "Treprostinil",
  epoprostenol: "Epoprostenol",
  iloprost: "Iloprost",
  nintedanib: "Nintedanib",
  pirfenidone: "Pirfenidona",
  mexiletine: "Mexiletina",
  disopyramide: "Disopiramida",
  quinidine: "Quinidina",
  procainamide: "Procainamida",
  aliskiren: "Aliskireno",
  vericiguat: "Vericiguat",
  mavacamten: "Mavacamtén",
  inclisiran: "Inclisirán",
  evolocumab: "Evolocumab",
  alirocumab: "Alirocumab",
  "bempedoic acid": "Ácido Bempedoico",
  lomitapide: "Lomitapida",
  mipomersen: "Mipomersén",
  "icosapent ethyl": "Icosapento De Etilo",
  colesevelam: "Colesevelam",
  colestipol: "Colestipol",
  cholestyramine: "Colestiramina",
  nesiritide: "Nesiritida",
  levosimendan: "Levosimendán",
  tezosentan: "Tezosentán",
  droxidopa: "Droxidopa",
  midodrine: "Midodrina",
  phenylephrine: "Fenilefrina",
  ephedrine: "Efedrina",
  isoprenaline: "Isoprenalina",

  // --- Neuro / psiquiatría ---
  cariprazine: "Cariprazina",
  brexpiprazole: "Brexpiprazol",
  lurasidone: "Lurasidona",
  asenapine: "Asenapina",
  iloperidone: "Iloperidona",
  lumateperone: "Lumateperona",
  pimavanserin: "Pimavanserina",
  cannabidiol: "Cannabidiol",
  nabiximols: "Nabiximols",
  tetrabenazine: "Tetrabenazina",
  deutetrabenazine: "Deutetrabenazina",
  valbenazine: "Valbenazina",
  fingolimod: "Fingolimod",
  siponimod: "Siponimod",
  ozanimod: "Ozanimod",
  ponesimod: "Ponesimod",
  "dimethyl fumarate": "Dimetilfumarato",
  "diroximel fumarate": "Diroximel Fumarato",
  teriflunomide: "Teriflunomida",
  ocrelizumab: "Ocrelizumab",
  "glatiramer acetate": "Acetato De Glatiramer",
  "interferon beta-1a": "Interferón Beta-1a",
  "interferon beta-1b": "Interferón Beta-1b",
  "peginterferon beta-1a": "Peginterferón Beta-1a",
  edaravone: "Edaravona",
  nusinersen: "Nusinersén",
  risdiplam: "Risdiplam",
  "onasemnogene abeparvovec": "Onasemnogén Abeparvovec",
  erenumab: "Erenumab",
  galcanezumab: "Galcanezumab",
  fremanezumab: "Fremanezumab",
  eptinezumab: "Eptinezumab",
  lasmiditan: "Lasmiditán",
  ubrogepant: "Ubrogepant",
  rimegepant: "Rimegepant",
  atogepant: "Atogepant",
  solriamfetol: "Solriamfetol",
  pitolisant: "Pitolisant",
  modafinil: "Modafinilo",
  armodafinil: "Armodafinilo",
  methylphenidate: "Metilfenidato",
  dexmethylphenidate: "Dexmetilfenidato",
  lisdexamfetamine: "Lisdexanfetamina",
  atomoxetine: "Atomoxetina",
  guanfacine: "Guanfacina",
  viloxazine: "Viloxazina",
  esketamine: "Esketamina",
  brexanolone: "Brexanolona",
  zuranolone: "Zuranolona",
  safinamide: "Safinamida",
  opicapone: "Opicapona",
  istradefylline: "Istradefilina",
  apomorphine: "Apomorfina",
  amantadine: "Amantadina",
  tasimelteon: "Tasimelteón",
  ramelteon: "Ramelteón",
  suvorexant: "Suvorexant",
  lemborexant: "Lemborexant",
  daridorexant: "Daridorexant",
  "gabapentin enacarbil": "Gabapentina Enacarbilo",
  cenobamate: "Cenobamato",
  stiripentol: "Estiripentol",
  fenfluramine: "Fenfluramina",
  rufinamide: "Rufinamida",
  felbamate: "Felbamato",
  tiagabine: "Tiagabina",
  "cannabidiol seizures": "Cannabidiol",

  // --- Antiinfecciosos nuevos ---
  "ceftolozane/tazobactam": "Ceftolozano/Tazobactam",
  "ceftazidime/avibactam": "Ceftazidima/Avibactam",
  "meropenem/vaborbactam": "Meropenem/Vaborbactam",
  "imipenem/cilastatin/relebactam": "Imipenem/Cilastatina/Relebactam",
  cefiderocol: "Cefiderocol",
  ceftobiprole: "Ceftobiprol",
  delafloxacin: "Delafloxacino",
  omadacycline: "Omadaciclina",
  eravacycline: "Eravaciclina",
  sarecycline: "Sareciclina",
  plazomicin: "Plazomicina",
  lefamulin: "Lefamulina",
  oritavancin: "Oritavancina",
  dalbavancin: "Dalbavancina",
  telavancin: "Telavancina",
  tedizolid: "Tedizolid",
  fidaxomicin: "Fidaxomicina",
  rezafungin: "Rezafungina",

  // --- Antivirales nuevos ---
  letermovir: "Letermovir",
  maribavir: "Maribavir",
  cidofovir: "Cidofovir",
  foscarnet: "Foscarnet",
  remdesivir: "Remdesivir",
  molnupiravir: "Molnupiravir",
  "nirmatrelvir/ritonavir": "Nirmatrelvir/Ritonavir",
  "baloxavir marboxil": "Baloxavir Marboxilo",
  peramivir: "Peramivir",
  tecovirimat: "Tecovirimat",
  bictegravir: "Bictegravir",
  cabotegravir: "Cabotegravir",
  rilpivirine: "Rilpivirina",
  etravirine: "Etravirina",
  doravirine: "Doravirina",
  maraviroc: "Maraviroc",
  enfuvirtide: "Enfuvirtida",
  fostemsavir: "Fostemsavir",
  ibalizumab: "Ibalizumab",
  lenacapavir: "Lenacapavir",
  "tenofovir alafenamide": "Tenofovir Alafenamida",
  cobicistat: "Cobicistat",
  elvitegravir: "Elvitegravir",
  velpatasvir: "Velpatasvir",
  ledipasvir: "Ledipasvir",
  "glecaprevir/pibrentasvir": "Glecaprevir/Pibrentasvir",
  "elbasvir/grazoprevir": "Elbasvir/Grazoprevir",
  "tenofovir/emtricitabine": "Tenofovir/Emtricitabina",

  // --- Antifúngicos / antiprotozoarios nuevos ---
  isavuconazole: "Isavuconazol",
  anidulafungin: "Anidulafungina",
  tafenoquine: "Tafenoquina",
  fexinidazole: "Fexinidazol",
  miltefosine: "Miltefosina",
  eflornithine: "Eflornitina",
  ibrexafungerp: "Ibrexafungerp",
  oteseconazole: "Oteseconazol",
  fosmanogepix: "Fosmanogepix",

  // --- GI ---
  linaclotide: "Linaclotida",
  plecanatide: "Plecanatida",
  lubiprostone: "Lubiprostona",
  prucalopride: "Prucaloprida",
  tegaserod: "Tegaserod",
  naloxegol: "Naloxegol",
  methylnaltrexone: "Metilnaltrexona",
  naldemedine: "Naldemedina",
  eluxadoline: "Eluxadolina",
  alosetron: "Alosetrón",
  vonoprazan: "Vonoprazán",
  "obeticholic acid": "Ácido Obeticólico",
  elafibranor: "Elafibranor",
  resmetirom: "Resmetirom",
  "rifamycin sv": "Rifamicina SV",
  crofelemer: "Crofelémero",
  teduglutide: "Teduglutida",
  "velaglucerase alfa": "Velaglucerasa Alfa",

  // --- Dermatología avanzada ---
  tralokinumab: "Tralokinumab",
  crisaborole: "Crisaborol",
  "ruxolitinib cream": "Ruxolitinib Tópico",
  "roflumilast cream": "Roflumilast Tópico",
  tapinarof: "Tapinarof",
  deucravacitinib: "Deucravacitinib",
  spesolimab: "Spesolimab",
  bimekizumab: "Bimekizumab",
  pimecrolimus: "Pimecrolimus",
  "tacrolimus ointment": "Tacrolimus Tópico",
  "ivermectin topical": "Ivermectina Tópica",
  "metronidazole topical": "Metronidazol Tópico",
  "azelaic acid": "Ácido Azelaico",
  "dapsone topical": "Dapsona Tópica",
  "clindamycin topical": "Clindamicina Tópica",
  "erythromycin topical": "Eritromicina Tópica",
  "mupirocin nasal": "Mupirocina Nasal",
  imiquimod: "Imiquimod",
  "ingenol mebutate": "Ingenol Mebutato",
  "fluorouracil topical": "Fluorouracilo Tópico",
  hydroquinone: "Hidroquinona",
  "eflornithine cream": "Eflornitina Tópica",
  minoxidil: "Minoxidil",
  "spironolactone topical": "Espironolactona Tópica",
  calcineurin: "Calcineurina",

  // --- Oftalmología ---
  netarsudil: "Netarsudil",
  "latanoprostene bunod": "Latanoprosteno Bunod",
  "cyclosporine ophthalmic": "Ciclosporina Oftálmica",
  lifitegrast: "Lifitegrast",
  ranibizumab: "Ranibizumab",
  aflibercept: "Aflibercept",
  brolucizumab: "Brolucizumab",
  faricimab: "Faricimab",
  pegaptanib: "Pegaptanib",
  verteporfin: "Verteporfina",
  ocriplasmin: "Ocriplasmina",
  difluprednate: "Difluprednato",
  loteprednol: "Loteprednol",
  nepafenac: "Nepafenaco",
  bromfenac: "Bromfenaco",
  "ketorolac ophthalmic": "Ketorolaco Oftálmico",
  olopatadine: "Olopatadina",
  "cromolyn ophthalmic": "Cromoglicato Oftálmico",
  besifloxacin: "Besifloxacino",
  "gatifloxacin ophthalmic": "Gatifloxacino Oftálmico",

  // --- Hematología / coagulación / enfermedades raras ---
  caplacizumab: "Caplacizumab",
  emicizumab: "Emicizumab",
  "andexanet alfa": "Andexanet Alfa",
  idarucizumab: "Idarucizumab",
  antithrombin: "Antitrombina",
  eptifibatide: "Eptifibatida",
  tirofiban: "Tirofibán",
  abciximab: "Abciximab",
  reteplase: "Reteplasa",
  tenecteplase: "Tenecteplasa",
  urokinase: "Uroquinasa",
  defibrotide: "Defibrotida",
  lusutrombopag: "Lusutrombopag",
  voxelotor: "Voxelotor",
  crizanlizumab: "Crizanlizumab",
  luspatercept: "Luspatercept",
  betibeglogene: "Betibeglogén Autotemcel",
  migalastat: "Migalastat",
  "agalsidase beta": "Agalsidasa Beta",
  imiglucerase: "Imiglucerasa",
  "taliglucerase alfa": "Taliglucerasa Alfa",
  eliglustat: "Eliglustat",
  miglustat: "Miglustat",
  "sebelipase alfa": "Sebelipasa Alfa",
  "alglucosidase alfa": "Alglucosidasa Alfa",
  "avalglucosidase alfa": "Avalglucosidasa Alfa",
  laronidase: "Laronidasa",
  idursulfase: "Idursulfasa",
  galsulfase: "Galsulfasa",
  "elosulfase alfa": "Elosulfasa Alfa",
  "vestronidase alfa": "Vestronidasa Alfa",
  "cerliponase alfa": "Cerliponasa Alfa",
  "asfotase alfa": "Asfotasa Alfa",
  "pegvaliase": "Pegvaliasa",
  sapropterin: "Sapropterina",
  nitisinone: "Nitisinona",
  "carglumic acid": "Ácido Carglúmico",
  betaine: "Betaína",
  "sodium phenylbutyrate": "Fenilbutirato De Sodio",
  "glycerol phenylbutyrate": "Fenilbutirato De Glicerol",
  "elexacaftor/tezacaftor/ivacaftor": "Elexacaftor/Tezacaftor/Ivacaftor",
  ivacaftor: "Ivacaftor",
  "lumacaftor/ivacaftor": "Lumacaftor/Ivacaftor",
  "tezacaftor/ivacaftor": "Tezacaftor/Ivacaftor",
  "dornase alfa": "Dornasa Alfa",
  "mannitol inhaled": "Manitol Inhalado",
  "hypertonic saline": "Solución Salina Hipertónica",

  // --- Inmunoglobulinas / anticuerpos misceláneos ---
  palivizumab: "Palivizumab",
  nirsevimab: "Nirsevimab",
  bezlotoxumab: "Bezlotoxumab",
  raxibacumab: "Raxibacumab",
  obiltoxaximab: "Obiltoxaximab",
  "tixagevimab/cilgavimab": "Tixagevimab/Cilgavimab",
  sotrovimab: "Sotrovimab",
  bamlanivimab: "Bamlanivimab",
  "casirivimab/imdevimab": "Casirivimab/Imdevimab",
  sugemalimab: "Sugemalimab",
  tezepelumab: "Tezepelumab",
  lebrikizumab: "Lebrikizumab",
  nemolizumab: "Nemolizumab",
};

/**
 * Mapa de localización EN→ES de las VÍAS de administración.
 *
 * Las claves son los códigos tal como vienen en `openfda.route` (MAYÚSCULAS).
 * Cubre las vías más frecuentes; las no mapeadas caen a Title Case del inglés
 * (ver `localizeRoute`). Las traducciones siguen la terminología de farmacopea
 * en español (femenino concordando con "vía": Oral, Intravenosa, Tópica…).
 */
const ROUTE_ES_MAP: Readonly<Record<string, string>> = {
  ORAL: "Oral",
  INTRAVENOUS: "Intravenosa",
  INTRAMUSCULAR: "Intramuscular",
  SUBCUTANEOUS: "Subcutánea",
  TOPICAL: "Tópica",
  INHALATION: "Inhalatoria",
  "RESPIRATORY (INHALATION)": "Inhalatoria",
  OPHTHALMIC: "Oftálmica",
  RECTAL: "Rectal",
  NASAL: "Nasal",
  VAGINAL: "Vaginal",
  TRANSDERMAL: "Transdérmica",
  SUBLINGUAL: "Sublingual",
  BUCCAL: "Bucal",
  OTIC: "Ótica",
  INTRADERMAL: "Intradérmica",
  INTRAARTICULAR: "Intraarticular",
  INTRATHECAL: "Intratecal",
  EPIDURAL: "Epidural",
  CUTANEOUS: "Cutánea",
  PARENTERAL: "Parenteral",
  INTRAPERITONEAL: "Intraperitoneal",
  URETHRAL: "Uretral",
  DENTAL: "Dental",
};

// --- Shapes de las APIs (narrowing sobre `unknown`, sin `any`) ---------------

/** Respuesta de `GET /rxcui.json?name={name}`. */
interface RxNormIdGroupResponse {
  idGroup?: {
    name?: string;
    rxnormId?: string[];
  };
}

/** Respuesta de `GET /rxcui/{rxcui}/properties.json`. */
interface RxNormPropertiesResponse {
  properties?: {
    rxcui?: string;
    name?: string;
    synonym?: string;
    tty?: string;
  };
}

/** Bloque `openfda` dentro de un resultado de etiqueta OpenFDA. */
interface OpenFdaMeta {
  brand_name?: string[];
  generic_name?: string[];
  substance_name?: string[];
  product_ndc?: string[];
  route?: string[];
  pharm_class_epc?: string[];
  pharm_class_moa?: string[];
  pharm_class_cs?: string[];
  pharm_class_pe?: string[];
}

/** Un resultado de etiqueta de OpenFDA Drug Labels. */
interface OpenFdaLabelResult {
  indications_and_usage?: string[];
  warnings?: string[];
  adverse_reactions?: string[];
  contraindications?: string[];
  dosage_and_administration?: string[];
  openfda?: OpenFdaMeta;
}

/** Respuesta de `GET /drug/label.json`. */
interface OpenFdaLabelResponse {
  results?: OpenFdaLabelResult[];
}

/** Una clase mínima dentro de la respuesta de RxClass. */
interface RxClassMinConcept {
  classId?: string;
  className?: string;
  classType?: string;
}

/** Ítem de `rxclassDrugInfoList` en RxClass. */
interface RxClassDrugInfo {
  rxclassMinConceptItem?: RxClassMinConcept;
}

/** Respuesta de `GET /rxclass/class/byRxcui.json?relaSource=ATC`. */
interface RxClassByRxcuiResponse {
  rxclassDrugInfoList?: {
    rxclassDrugInfo?: RxClassDrugInfo[];
  };
}

/** Datos derivados de RxClass (ATC). */
interface RxClassData {
  /** Código ATC (classId), p.ej. "A10BA02". */
  atcCode: string | null;
  /** Nombre de la clase ATC (className), p.ej. "Biguanides". */
  atcClassName: string | null;
  /**
   * true si la clase ATC elegida es de COMBINACIÓN (fallback): todas las clases
   * ATC ligadas al rxcui eran combinaciones, así que no se pudo aislar la de
   * monodroga. Marca trazabilidad (dato potencialmente poco específico).
   */
  atcIsCombo: boolean;
}

/** Registro de un fallo individual, persistido en fetch-errors.json. */
interface FetchError {
  /** Genérico que se estaba procesando. */
  drug: string;
  /** Fuente donde ocurrió el fallo. */
  source: "RxNorm" | "OpenFDA" | "RxClass";
  /** Motivo legible del fallo. */
  reason: string;
}

/** Resultado de procesar un genérico: el SeedDrug normalizado + procedencia. */
interface ProcessResult {
  drug: SeedDrug;
  /** Banderas de qué fuente aportó datos (para el log de progreso). */
  fromRxNorm: boolean;
  fromOpenFda: boolean;
  /** true si RxClass aportó un código ATC. */
  fromRxClass: boolean;
  /**
   * true si el label de OpenFDA elegido es COMBINADO (fallback): no se halló un
   * label mono-ingrediente y el dato puede estar contaminado.
   */
  isCombo: boolean;
}

// --- Utilidades genéricas ----------------------------------------------------

/**
 * Espera el número de milisegundos indicado.
 * @param ms milisegundos a esperar
 */
function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Type guard: comprueba que un valor sea un objeto plano (no null, no array).
 * @param value valor a inspeccionar
 * @returns true si es un Record indexable por string
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Realiza un fetch JSON con timeout, retry y backoff exponencial.
 *
 * Reintenta ante respuestas 429/5xx y errores de red/timeout (máx MAX_RETRIES).
 * Lanza un Error explícito si se agotan los intentos o ante 4xx no recuperables.
 *
 * @param url URL absoluta a consultar
 * @returns el cuerpo de la respuesta parseado como `unknown` (a validar por el caller)
 * @throws Error si la respuesta no es recuperable o se agotan los reintentos
 */
async function fetchJson(url: string): Promise<unknown> {
  let lastError = "desconocido";

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });

      // 404 en OpenFDA = "sin resultados" para ese genérico; no es recuperable
      // por retry y lo tratamos como ausencia de datos (lo decide el caller).
      if (response.status === 404) {
        return { __notFound: true };
      }

      // 429 o 5xx → recuperable con backoff.
      if (response.status === 429 || response.status >= 500) {
        lastError = `HTTP ${response.status}`;
        throw new Error(lastError);
      }

      // Otros 4xx → fallo no recuperable; abortamos los reintentos.
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} (no recuperable)`);
      }

      const json: unknown = await response.json();
      return json;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);

      // 4xx no recuperable: propagar sin reintentar.
      if (lastError.includes("no recuperable")) {
        throw error instanceof Error ? error : new Error(lastError);
      }

      // Último intento agotado: propagar.
      if (attempt === MAX_RETRIES) {
        throw new Error(`Fallo tras ${MAX_RETRIES} intentos: ${lastError}`);
      }

      // Backoff exponencial antes de reintentar.
      await delay(BACKOFF_BASE_MS * 2 ** (attempt - 1));
    } finally {
      clearTimeout(timer);
    }
  }

  // Inalcanzable, pero satisface el control de flujo del compilador.
  throw new Error(`Fallo inesperado: ${lastError}`);
}

/**
 * Indica si una respuesta corresponde al sentinel de "404 / sin resultados".
 * @param value respuesta cruda de `fetchJson`
 */
function isNotFound(value: unknown): boolean {
  return isRecord(value) && value.__notFound === true;
}

/**
 * Quita el prefijo numérico/encabezado de sección típico de las etiquetas FDA
 * (p.ej. "1 INDICATIONS AND USAGE", "6.1 ADVERSE REACTIONS") al inicio del texto.
 *
 * Heurística: número de sección opcional ("1" o "1.2") seguido de una secuencia
 * de palabras EN MAYÚSCULAS (el título de la sección). Se aplica de forma
 * conservadora: sólo elimina el encabezado si el resto del texto queda no vacío.
 *
 * @param text texto ya colapsado en una línea
 * @returns texto sin el encabezado de sección inicial
 */
function stripSectionHeader(text: string): string {
  // 1) Caso "1.2 ALL CAPS WORDS ..." → quitamos número + título en mayúsculas.
  const headerRe = /^\s*\d+(?:\.\d+)*\s+(?:[A-Z][A-Z'/-]*(?:\s+(?:AND|OR|OF|&)\s+|\s+)){1,8}/;
  const withoutHeader = text.replace(headerRe, "").trim();
  if (withoutHeader.length > 0 && withoutHeader !== text) {
    return withoutHeader;
  }
  // 2) Caso sólo numérico al inicio ("1 ..." sin título en caps reconocible).
  const numOnly = text.replace(/^\s*\d+(?:\.\d+)*\s+/, "").trim();
  return numOnly.length > 0 ? numOnly : text;
}

/**
 * Limpia un fragmento de texto de etiqueta OpenFDA: colapsa espacios y elimina
 * el encabezado de sección redundante.
 * @param raw texto crudo proveniente de la etiqueta
 * @returns texto normalizado en una sola línea, sin encabezado
 */
function cleanLabelText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  return stripSectionHeader(collapsed);
}

/**
 * Recorta un texto a una longitud máxima sin partir palabras a la mitad,
 * añadiendo una elipsis si hubo recorte.
 * @param text texto a recortar
 * @param max longitud máxima en caracteres
 * @returns texto recortado
 */
function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const slice = text.slice(0, max);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

// --- Integración RxNorm ------------------------------------------------------

/**
 * Obtiene el rxcui (rxnorm_id) de un genérico vía RxNorm.
 * @param name nombre genérico en inglés
 * @returns el primer rxcui encontrado, o null si no hay
 * @throws Error si la API falla de forma no recuperable
 */
async function fetchRxcui(name: string): Promise<string | null> {
  const url = `${RXNORM_BASE}/rxcui.json?name=${encodeURIComponent(name)}`;
  const raw = await fetchJson(url);

  if (isNotFound(raw) || !isRecord(raw)) {
    return null;
  }

  const data = raw as RxNormIdGroupResponse;
  const ids = data.idGroup?.rxnormId;
  if (Array.isArray(ids)) {
    const first = ids[0];
    if (typeof first === "string" && first.length > 0) {
      return first;
    }
  }
  return null;
}

/** Propiedades extraídas de RxNorm para un rxcui. */
interface RxNormProps {
  /** Nombre canónico del concepto en RxNorm. */
  name: string | null;
}

/**
 * Obtiene las propiedades de un concepto RxNorm por su rxcui.
 * @param rxcui identificador RxNorm
 * @returns propiedades normalizadas (name), o null si no hay datos
 * @throws Error si la API falla de forma no recuperable
 */
async function fetchRxNormProperties(rxcui: string): Promise<RxNormProps | null> {
  const url = `${RXNORM_BASE}/rxcui/${encodeURIComponent(rxcui)}/properties.json`;
  const raw = await fetchJson(url);

  if (isNotFound(raw) || !isRecord(raw)) {
    return null;
  }

  const data = raw as RxNormPropertiesResponse;
  const props = data.properties;
  if (!props) {
    return null;
  }

  return {
    name: typeof props.name === "string" ? props.name : null,
  };
}

// --- Integración RxClass (ATC) ----------------------------------------------

/**
 * Indica si un className ATC corresponde a un producto/clase de COMBINACIÓN.
 *
 * RxClass `byRxcui?relaSource=ATC` devuelve TODAS las clases ATC ligadas al rxcui,
 * incluidas las de productos combinados (p.ej. "A10BD — Combinations of oral blood
 * glucose lowering drugs" para metformina, que aparece porque entra en combos
 * comerciales). Detectamos esas clases por la palabra "combination"/"combinations"
 * en el nombre (case-insensitive) para poder excluirlas.
 *
 * @param className nombre de la clase ATC (puede venir undefined)
 * @returns true si el nombre denota una combinación
 */
function isCombinationClassName(className: string | undefined): boolean {
  if (typeof className !== "string") {
    return false;
  }
  return /\bcombinations?\b/i.test(className);
}

/**
 * Obtiene el código y la clase ATC de un rxcui vía RxClass (RxNav).
 *
 * Heurística (en español, para evitar el BUG de elegir clases de COMBINACIÓN):
 *   1. Recogemos todos los conceptos ATC con `classId` válido.
 *   2. EXCLUIMOS los de combinación (className con "combination(s)"): RxClass los
 *      lista junto a las monodroga porque el fármaco también participa en combos
 *      comerciales, y elegirlos contamina `atc_code`/`drug_class`. Ejemplo del
 *      bug: metformina mezclaba A10BA02 (Biguanides) con A10BD (Combinations of
 *      oral blood glucose lowering drugs) y se quedaba con la combinación.
 *   3. De los NO-combinación restantes elegimos el más específico (classId más
 *      largo = nivel ATC inferior; nivel 5 "A10BA02" sobre "A10").
 *   4. Sólo si TODOS los conceptos eran de combinación caemos a la primera (la
 *      más específica entre ellas) marcándola como fallback `atcIsCombo`.
 *
 * Verificación esperada: metformina → A10BA*, amoxicilina → J01CA*,
 * aspirina → algo coherente (no A01AD* dental, que es de combinación/uso local).
 *
 * Devuelve también el `className` para usarlo como `drug_class` canónica si
 * OpenFDA no dio una clase mono confiable. Si no hay clases ATC, ambos null.
 *
 * @param rxcui identificador RxNorm
 * @returns datos ATC (atcCode/atcClassName/atcIsCombo); null si no hay clase ATC
 * @throws Error si la API falla de forma no recuperable
 */
async function fetchRxClassAtc(rxcui: string): Promise<RxClassData> {
  const url = `${RXCLASS_BY_RXCUI_URL}?rxcui=${encodeURIComponent(rxcui)}&relaSource=ATC`;
  const raw = await fetchJson(url);

  const empty: RxClassData = { atcCode: null, atcClassName: null, atcIsCombo: false };
  if (isNotFound(raw) || !isRecord(raw)) {
    return empty;
  }

  const data = raw as RxClassByRxcuiResponse;
  const list = data.rxclassDrugInfoList?.rxclassDrugInfo;
  if (!Array.isArray(list) || list.length === 0) {
    return empty;
  }

  // Recogemos conceptos ATC válidos (con classId no vacío), deduplicando por
  // classId (RxClass repite el mismo concepto por cada producto que lo enlaza).
  const seen = new Set<string>();
  const concepts: RxClassMinConcept[] = [];
  for (const info of list) {
    const c = info.rxclassMinConceptItem;
    if (c !== undefined && typeof c.classId === "string" && c.classId.length > 0) {
      if (!seen.has(c.classId)) {
        seen.add(c.classId);
        concepts.push(c);
      }
    }
  }

  if (concepts.length === 0) {
    return empty;
  }

  // Comparador: más específico primero (classId más largo = nivel inferior).
  const bySpecificity = (a: RxClassMinConcept, b: RxClassMinConcept): number =>
    (b.classId?.length ?? 0) - (a.classId?.length ?? 0);

  // Separamos combinaciones de monodroga.
  const nonCombo = concepts.filter((c) => !isCombinationClassName(c.className));
  const useCombo = nonCombo.length === 0; // sólo si TODO era combinación
  const pool = useCombo ? concepts : nonCombo;

  pool.sort(bySpecificity);
  const best = pool[0];
  if (!best) {
    return empty;
  }

  return {
    atcCode: typeof best.classId === "string" && best.classId.length > 0 ? best.classId : null,
    atcClassName:
      typeof best.className === "string" && best.className.length > 0 ? best.className : null,
    atcIsCombo: useCombo,
  };
}

// --- Integración OpenFDA -----------------------------------------------------

/** Datos normalizados extraídos de la etiqueta OpenFDA. */
interface OpenFdaData {
  indications: string[];
  contraindications: string[];
  adverseEffects: AdverseEffect[];
  routeOfAdministration: string[];
  drugClass: string | null;
  ndcCode: string | null;
  brandNames: string[];
  /**
   * true si el label elegido es COMBINADO (más de un principio activo): no se
   * pudo aislar un label mono-ingrediente para el objetivo. Marca fallback.
   */
  isCombo: boolean;
}

/**
 * Construye la URL de OpenFDA, añadiendo la API key si está en el entorno.
 * @param genericName nombre genérico (en mayúsculas para el search)
 * @returns URL absoluta lista para consultar
 */
function buildOpenFdaUrl(genericName: string): string {
  const search = encodeURIComponent(`openfda.generic_name:${genericName.toUpperCase()}`);
  let url = `${OPENFDA_LABEL_URL}?search=${search}&limit=${OPENFDA_LABEL_LIMIT}`;

  // API key opcional: nunca hardcodeada, sólo desde el entorno.
  const apiKey = process.env.OPENFDA_API_KEY;
  if (typeof apiKey === "string" && apiKey.length > 0) {
    url += `&api_key=${encodeURIComponent(apiKey)}`;
  }
  return url;
}

/**
 * Extrae la lista de principios activos de un label, normalizada a minúsculas
 * y sin duplicados. Prioriza `openfda.generic_name`; si falta, usa
 * `openfda.substance_name`.
 * @param meta bloque openfda del label
 * @returns lista de ingredientes (lowercase, sin vacíos ni duplicados)
 */
function extractActiveIngredients(meta: OpenFdaMeta): string[] {
  const source = Array.isArray(meta.generic_name) && meta.generic_name.length > 0
    ? meta.generic_name
    : meta.substance_name;
  if (!Array.isArray(source)) {
    return [];
  }
  const seen = new Set<string>();
  for (const item of source) {
    if (typeof item === "string") {
      const norm = item.trim().toLowerCase();
      if (norm.length > 0) {
        seen.add(norm);
      }
    }
  }
  return Array.from(seen);
}

/**
 * Indica si un label corresponde a un producto MONO-ingrediente cuyo único
 * principio activo coincide (case-insensitive) con el genérico objetivo.
 *
 * Tolera ligeras variantes: el ingrediente del label puede traer sufijos de sal
 * (p.ej. "albuterol sulfate") — basta con que empiece por el objetivo o sea igual.
 *
 * @param result label de OpenFDA
 * @param target genérico objetivo (en inglés, como en la semilla)
 * @returns true si es mono-ingrediente y coincide con el objetivo
 */
function isMonoIngredientMatch(result: OpenFdaLabelResult, target: string): boolean {
  const meta = result.openfda ?? {};
  const ingredients = extractActiveIngredients(meta);
  // noUncheckedIndexedAccess: validamos longitud y existencia del elemento.
  const only = ingredients.length === 1 ? ingredients[0] : undefined;
  if (only === undefined) {
    return false;
  }
  const goal = target.trim().toLowerCase();
  // Igualdad exacta o el ingrediente es "<objetivo> <sal/forma>".
  return only === goal || only.startsWith(`${goal} `);
}

/**
 * Deriva la clase farmacológica (drug_class) priorizando el establishment
 * pharmacologic class (EPC) y cayendo a MoA/CS/PE si no existe.
 * @param meta bloque openfda de la etiqueta
 * @returns la primera clase disponible, o null
 */
function deriveDrugClass(meta: OpenFdaMeta): string | null {
  const candidates = [
    meta.pharm_class_epc,
    meta.pharm_class_moa,
    meta.pharm_class_cs,
    meta.pharm_class_pe,
  ];
  for (const list of candidates) {
    if (Array.isArray(list)) {
      const first = list[0];
      if (typeof first === "string" && first.length > 0) {
        return first;
      }
    }
  }
  return null;
}

/**
 * Convierte un campo array-de-strings de la etiqueta en una lista de ítems limpia.
 *
 * Estrategia de troceado (cuando `splitItems` es true):
 *   1) Primero intenta partir por VIÑETAS / saltos de línea del texto crudo
 *      (caracteres «•», «·», «‣», «-» al inicio de línea, o dobles saltos),
 *      que es como suelen venir las listas de indicaciones/contraindicaciones.
 *   2) Si no detecta viñetas, cae a una partición por oraciones (punto/;).
 * Cada ítem se limpia (quita encabezado de sección, colapsa espacios) y se
 * recorta a `MAX_TEXT_LEN`. Se descartan los fragmentos triviales (< 4 chars).
 *
 * @param field campo crudo de la etiqueta (puede ser undefined)
 * @param splitItems si true, divide el texto en ítems (viñetas u oraciones)
 * @returns lista de fragmentos no vacíos, limpios y recortados
 */
function extractTextList(field: string[] | undefined, splitItems: boolean): string[] {
  if (!Array.isArray(field) || field.length === 0) {
    return [];
  }

  // Texto crudo unido conservando saltos de línea para detectar viñetas.
  const rawJoined = field.join("\n");

  if (!splitItems) {
    const single = cleanLabelText(rawJoined);
    return single.length > 0 ? [truncate(single, MAX_TEXT_LEN)] : [];
  }

  // 1) Intento por viñetas / saltos de línea.
  const bulletRe = /(?:^|\n)\s*(?:[•·‣▪◦*]|[-–](?=\s))\s*|\n{2,}/u;
  let pieces: string[];
  if (bulletRe.test(rawJoined)) {
    pieces = rawJoined.split(/(?:^|\n)\s*(?:[•·‣▪◦*]|[-–](?=\s))\s*|\n{2,}/u);
  } else {
    // 2) Sin viñetas: colapsamos y partimos por oraciones.
    pieces = cleanLabelText(rawJoined).split(/(?<=[.;])\s+(?=[A-Z(])/);
  }

  return pieces
    .map((p) => cleanLabelText(p))
    .filter((p) => p.length > 3)
    .map((p) => truncate(p, MAX_TEXT_LEN));
}

/**
 * Consulta OpenFDA y normaliza la etiqueta del genérico.
 *
 * Clasificación de efectos adversos: los provenientes de `warnings` se marcan
 * como "serious"; los de `adverse_reactions` como "common".
 *
 * @param genericName nombre genérico en inglés
 * @returns datos normalizados de OpenFDA, o null si no hay etiqueta
 * @throws Error si la API falla de forma no recuperable
 */
async function fetchOpenFdaData(genericName: string): Promise<OpenFdaData | null> {
  const raw = await fetchJson(buildOpenFdaUrl(genericName));

  if (isNotFound(raw) || !isRecord(raw)) {
    return null;
  }

  const data = raw as OpenFdaLabelResponse;
  const results = Array.isArray(data.results) ? data.results : [];
  if (results.length === 0) {
    return null;
  }

  // Selección del label: preferimos el primero MONO-ingrediente que coincida
  // con el objetivo (evita combos como sitagliptina+metformina). Si ninguno es
  // mono, caemos al primer resultado y marcamos `isCombo` para trazabilidad.
  const monoResult = results.find((r) => isMonoIngredientMatch(r, genericName));
  // noUncheckedIndexedAccess: results[0] puede ser undefined para el compilador.
  const result = monoResult ?? results[0];
  if (!result) {
    return null;
  }
  const isCombo = monoResult === undefined;

  const meta: OpenFdaMeta = result.openfda ?? {};

  // Efectos adversos: warnings → serious, adverse_reactions → common.
  const adverseEffects: AdverseEffect[] = [];
  for (const w of extractTextList(result.warnings, true)) {
    adverseEffects.push({ description: w, classification: "serious" });
  }
  for (const a of extractTextList(result.adverse_reactions, true)) {
    adverseEffects.push({ description: a, classification: "common" });
  }

  const firstNdc = Array.isArray(meta.product_ndc) ? meta.product_ndc[0] : undefined;
  const ndc = typeof firstNdc === "string" && firstNdc.length > 0 ? firstNdc : null;

  const routes =
    Array.isArray(meta.route) && meta.route.length > 0
      ? meta.route.filter((r): r is string => typeof r === "string")
      : [];

  const brands =
    Array.isArray(meta.brand_name) && meta.brand_name.length > 0
      ? meta.brand_name.filter((b): b is string => typeof b === "string")
      : [];

  return {
    indications: extractTextList(result.indications_and_usage, true),
    contraindications: extractTextList(result.contraindications, true),
    adverseEffects,
    routeOfAdministration: routes,
    // Si el label es combo, su clase EPC/MoA mezcla ingredientes → no confiable;
    // la dejamos en null para que RxClass (ATC) aporte la clase canónica.
    drugClass: isCombo ? null : deriveDrugClass(meta),
    ndcCode: ndc,
    brandNames: brands,
    isCombo,
  };
}

// --- Normalización al tipo Drug ---------------------------------------------

/**
 * Convierte un texto a Title Case simple (primera letra de cada palabra en
 * mayúscula, resto en minúscula). Para nombres de una sola palabra (los DCI).
 * @param text texto de entrada
 * @returns texto en Title Case
 */
function toTitleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/(^|[\s-])([a-záéíóúñ])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/**
 * Localiza el nombre genérico a español usando `GENERIC_ES_MAP`.
 *
 * Si el genérico (lowercase) está en el mapa, devuelve la DCI en español; si no,
 * devuelve el nombre original en Title Case. El nombre inglés se conserva aparte
 * (campo `source_name_en`) para trazabilidad.
 *
 * @param genericNameEn nombre genérico en inglés (de la semilla)
 * @returns nombre localizado en español (Title Case)
 */
function localizeGenericName(genericNameEn: string): string {
  const key = genericNameEn.trim().toLowerCase();
  return GENERIC_ES_MAP[key] ?? toTitleCase(genericNameEn);
}

/**
 * Localiza una vía de administración a español usando `ROUTE_ES_MAP`.
 *
 * El código de `openfda.route` viene en mayúsculas (p.ej. "ORAL"); buscamos por
 * la clave en mayúsculas. Si no está mapeada, devolvemos el Title Case del
 * inglés como respaldo (p.ej. "INTRAVITREAL" → "Intravitreal").
 *
 * @param routeEn vía en inglés tal como la da OpenFDA
 * @returns vía localizada en español (o Title Case si no está mapeada)
 */
function localizeRoute(routeEn: string): string {
  const key = routeEn.trim().toUpperCase();
  return ROUTE_ES_MAP[key] ?? toTitleCase(routeEn);
}

/**
 * Localiza una lista de vías de administración a español, deduplicando los
 * resultados (varias vías EN pueden colapsar a la misma traducción ES).
 *
 * @param routesEn vías en inglés (de `openfda.route`)
 * @returns vías localizadas en español, sin duplicados, en orden estable
 */
function localizeRoutes(routesEn: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of routesEn) {
    const es = localizeRoute(r);
    if (es.length > 0 && !seen.has(es)) {
      seen.add(es);
      out.push(es);
    }
  }
  return out;
}

/**
 * Genera un slug determinista a partir del nombre genérico (para ids estables
 * e idempotentes entre re-runs).
 * @param name nombre genérico
 * @returns slug en minúsculas con guiones
 */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/**
 * Forma del seed JSON. Es NUESTRO formato (no el contrato `Drug` de la API), así
 * que lo extendemos con metadatos de trazabilidad de la ingesta:
 *   - `source_name_en`: nombre genérico original en inglés (la fuente es EN).
 *   - `source_label_is_combo`: true si el label OpenFDA usado era combinado
 *     (fallback): los campos derivados de él pueden estar contaminados.
 * Estos campos extra se eliminan al cargar a la DB (la capa Prisma/Supabase
 * sólo conoce el tipo `Drug`).
 */
interface SeedDrug extends Drug {
  /** Nombre genérico en inglés de la fuente (RxNorm/OpenFDA). */
  source_name_en: string;
  /** true si el label OpenFDA elegido era combinado (dato potencialmente sucio). */
  source_label_is_combo: boolean;
}

/**
 * Construye el objeto `SeedDrug` normalizado combinando RxNorm + OpenFDA + RxClass.
 *
 * Reglas de derivación:
 *   - `generic_name`: localizado a español (Title Case) vía `GENERIC_ES_MAP`.
 *   - `source_name_en`: nombre canónico inglés (RxNorm si existe, si no semilla).
 *   - `atc_code`: classId ATC de RxClass (null si no hay).
 *   - `drug_class`: clase mono de OpenFDA si es confiable (no combo); si falta,
 *     el className ATC de RxClass.
 *   - `route_of_administration`: vías localizadas a español (`ROUTE_ES_MAP`).
 *
 * `created_at`/`updated_at` quedan en cadena vacía (no determinista lo pone la
 * capa de persistencia más adelante) para preservar la idempotencia del seed.
 *
 * @param genericName nombre genérico de la lista semilla (inglés)
 * @param rxcui rxnorm_id o null
 * @param rxProps propiedades RxNorm o null
 * @param fda datos OpenFDA o null
 * @param atc datos ATC de RxClass (atcCode/atcClassName)
 * @returns el SeedDrug normalizado
 */
function normalizeToDrug(
  genericName: string,
  rxcui: string | null,
  rxProps: RxNormProps | null,
  fda: OpenFdaData | null,
  atc: RxClassData,
): SeedDrug {
  // Nombre canónico inglés (preferimos RxNorm); el público va localizado a ES.
  const canonicalNameEn = rxProps?.name ?? genericName;
  const localizedName = localizeGenericName(genericName);
  const slug = slugify(genericName);

  // drug_class: clase mono confiable de OpenFDA o, en su defecto, className ATC.
  const drugClass = fda?.drugClass ?? atc.atcClassName ?? null;

  return {
    id: `drg-${slug}`,
    med_drug_id: `MED-${slug.toUpperCase()}`,
    generic_name: localizedName,
    source_name_en: canonicalNameEn,
    source_label_is_combo: fda?.isCombo ?? false,
    brand_names: [], // Marcas LATAM las aporta DIGEMID (TODO); openFDA es US.
    atc_code: atc.atcCode, // ATC vía RxClass (RxNav).
    rxnorm_id: rxcui,
    digemid_id: null, // TODO: DIGEMID.
    ndc_code: fda?.ndcCode ?? null,
    mechanism: null,
    // posology / interactions_text quedan null en la ingesta US: los aporta
    // CIMA (FT secciones 4.2 / 4.5) en la pasada de enriquecimiento ES.
    posology: null,
    indications: fda?.indications ?? [],
    contraindications: fda?.contraindications ?? [],
    interactions_text: null,
    adverse_effects: fda?.adverseEffects ?? [],
    pregnancy_category: null,
    lactation_safety: null,
    // Modelo estructurado (CIMA, migración 0016): null en la ingesta; se puebla
    // en una pasada de re-estructuración posterior.
    adverse_effect_groups: null,
    posology_sections: null,
    pregnancy: null,
    lactation: null,
    therapeutic_margin_narrow: false,
    drug_class: drugClass,
    // Vías localizadas EN→ES (ORAL→Oral, INTRAVENOUS→Intravenosa…); las no
    // mapeadas caen a Title Case. El texto libre (indications/etc.) sigue en EN.
    route_of_administration: localizeRoutes(fda?.routeOfAdministration ?? []),
    is_essential_who: false, // TODO: WHO Essential Medicines List.
    // La clasificación psicofarmacológica la asigna el script tag-psychotropics.ts
    // en una pasada posterior; en la ingesta inicial siempre es null.
    psychotropic_class: null,
    // El perfil psiquiátrico lo puebla enrich-psychotropics.ts después; null en ingesta.
    onset_of_action: null,
    half_life: null,
    discontinuation_syndrome: null,
    dose_equivalence: null,
    monitoring: null,
    created_at: "",
    updated_at: "",
    version: 1,
  };
}

// --- Procesamiento por fármaco ----------------------------------------------

/**
 * Procesa un único genérico: consulta RxNorm y OpenFDA (con throttling entre
 * cada llamada), normaliza y devuelve el resultado. Acumula fallos parciales en
 * `errors` sin lanzar, salvo que ambas fuentes fallen de forma irrecuperable.
 *
 * @param genericName nombre genérico de la semilla
 * @param errors acumulador de errores (se muta)
 * @returns el resultado del procesamiento
 */
async function processDrug(
  genericName: string,
  errors: FetchError[],
): Promise<ProcessResult> {
  let rxcui: string | null = null;
  let rxProps: RxNormProps | null = null;
  let fromRxNorm = false;

  // 1) RxNorm — rxcui.
  try {
    rxcui = await fetchRxcui(genericName);
    if (rxcui) {
      fromRxNorm = true;
    }
  } catch (error) {
    errors.push({
      drug: genericName,
      source: "RxNorm",
      reason: error instanceof Error ? error.message : String(error),
    });
  }

  await delay(REQUEST_DELAY_MS);

  // 2) RxNorm — propiedades (sólo si hubo rxcui).
  let atc: RxClassData = { atcCode: null, atcClassName: null, atcIsCombo: false };
  let fromRxClass = false;
  if (rxcui) {
    try {
      rxProps = await fetchRxNormProperties(rxcui);
    } catch (error) {
      errors.push({
        drug: genericName,
        source: "RxNorm",
        reason: `properties: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
    await delay(REQUEST_DELAY_MS);

    // 2b) RxClass — ATC (sólo si hubo rxcui).
    try {
      atc = await fetchRxClassAtc(rxcui);
      if (atc.atcCode !== null) {
        fromRxClass = true;
      }
    } catch (error) {
      errors.push({
        drug: genericName,
        source: "RxClass",
        reason: error instanceof Error ? error.message : String(error),
      });
    }
    await delay(REQUEST_DELAY_MS);
  }

  // 3) OpenFDA — etiqueta.
  let fda: OpenFdaData | null = null;
  let fromOpenFda = false;
  try {
    fda = await fetchOpenFdaData(genericName);
    if (fda) {
      fromOpenFda = true;
    }
  } catch (error) {
    errors.push({
      drug: genericName,
      source: "OpenFDA",
      reason: error instanceof Error ? error.message : String(error),
    });
  }

  await delay(REQUEST_DELAY_MS);

  const drug = normalizeToDrug(genericName, rxcui, rxProps, fda, atc);
  const isCombo = fda?.isCombo ?? false;
  return { drug, fromRxNorm, fromOpenFda, fromRxClass, isCombo };
}

// --- Persistencia ------------------------------------------------------------

/** Directorio raíz de este paquete (packages/db). */
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(SCRIPT_DIR, "..", "data");
const SEED_PATH = join(DATA_DIR, "drugs.seed.json");
const ERRORS_PATH = join(DATA_DIR, "fetch-errors.json");

/**
 * Escribe un objeto como JSON con 2 espacios de indentación y newline final.
 * @param path ruta destino
 * @param value valor serializable
 */
async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
}

// --- Orquestación ------------------------------------------------------------

/**
 * Punto de entrada del pipeline. Procesa la lista semilla en secuencia,
 * deduplica por `generic_name` (case-insensitive), ordena de forma estable y
 * escribe el seed JSON + el archivo de errores. Imprime progreso y stats.
 */
async function main(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });

  console.log(`MEDEX · ingesta de fármacos — ${SEED_GENERICS.length} genéricos`);
  console.log(`Fuentes: RxNorm (NIH) + RxClass (ATC) + OpenFDA Drug Labels\n`);

  const errors: FetchError[] = [];
  /** Mapa generic_name(lower) → SeedDrug, para deduplicar. */
  const byGeneric = new Map<string, SeedDrug>();
  let withData = 0;
  let comboCount = 0; // labels OpenFDA combinados (fallback).
  let atcCount = 0; // fármacos con código ATC.

  for (const [i, name] of SEED_GENERICS.entries()) {
    const idx = `${String(i + 1).padStart(2, "0")}/${SEED_GENERICS.length}`;

    try {
      const { drug, fromRxNorm, fromOpenFda, fromRxClass, isCombo } = await processDrug(
        name,
        errors,
      );

      // Dedup case-insensitive por generic_name normalizado.
      const key = drug.generic_name.toLowerCase();
      const hadData = fromRxNorm || fromOpenFda;
      if (hadData) {
        withData += 1;
      }
      if (fromRxClass) {
        atcCount += 1;
      }
      if (fromOpenFda && isCombo) {
        comboCount += 1;
      }

      if (!byGeneric.has(key)) {
        byGeneric.set(key, drug);
      }

      // Procedencia de cada dato para el log de progreso.
      const sources: string[] = [];
      if (fromRxNorm) sources.push("RxNorm(rxcui/props)");
      if (fromRxClass) sources.push(`RxClass(ATC:${drug.atc_code ?? "?"})`);
      if (fromOpenFda) sources.push(isCombo ? "OpenFDA(label·COMBO)" : "OpenFDA(label·mono)");
      const mark = hadData ? "✓" : "✗";
      const detail = sources.length > 0 ? sources.join(" + ") : "sin datos";
      console.log(`  ${mark} [${idx}] ${name.padEnd(16)} → ${detail}`);
    } catch (error) {
      // Fallo total e inesperado del fármaco: lo registramos y seguimos.
      errors.push({
        drug: name,
        source: "RxNorm",
        reason: `inesperado: ${error instanceof Error ? error.message : String(error)}`,
      });
      console.log(`  ✗ [${idx}] ${name.padEnd(16)} → error inesperado`);
    }
  }

  // Orden estable por generic_name para idempotencia entre re-runs.
  const drugs = Array.from(byGeneric.values()).sort((a, b) =>
    a.generic_name.localeCompare(b.generic_name),
  );

  // Errores también ordenados de forma estable (drug, luego source).
  errors.sort((a, b) => a.drug.localeCompare(b.drug) || a.source.localeCompare(b.source));

  await writeJson(SEED_PATH, drugs);
  await writeJson(ERRORS_PATH, errors);

  // Stats finales.
  console.log("\n— Estadísticas —");
  console.log(`  Consultados:      ${SEED_GENERICS.length}`);
  console.log(`  Con datos:        ${withData}`);
  console.log(`  Con ATC:          ${atcCount}`);
  console.log(`  Combo (fallback): ${comboCount}`);
  console.log(`  Únicos (seed):    ${drugs.length}`);
  console.log(`  Errores:          ${errors.length}`);
  console.log(`  Seed JSON:        ${SEED_PATH}`);
  console.log(`  Errores JSON:     ${ERRORS_PATH}`);
}

main().catch((error: unknown) => {
  // Fallo catastrófico (p.ej. no se puede escribir el disco): salida no-cero.
  console.error("\nFallo catastrófico del pipeline:");
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
