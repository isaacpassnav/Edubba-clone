INSERT OR IGNORE INTO drugs (
  id,
  med_drug_id,
  generic_name,
  drug_class,
  indications
) VALUES
  (
    'drug-ibuprofen',
    'MED-IBUPROFEN',
    'Ibuprofeno',
    'AINE',
    'dolor; fiebre; inflamacion'
  ),
  (
    'drug-warfarin',
    'MED-WARFARIN',
    'Warfarina',
    'Anticoagulante',
    'prevencion de trombosis; fibrilacion auricular'
  ),
  (
    'drug-lithium',
    'MED-LITHIUM',
    'Litio',
    'Estabilizador del animo',
    'trastorno bipolar'
  ),
  (
    'drug-methotrexate',
    'MED-METHOTREXATE',
    'Metotrexato',
    'Antimetabolito',
    'artritis reumatoide; oncologia'
  ),
  (
    'drug-aspirin',
    'MED-ASPIRIN',
    'Aspirina',
    'Antiagregante plaquetario',
    'prevencion cardiovascular; dolor; fiebre'
  ),
  (
    'drug-enalapril',
    'MED-ENALAPRIL',
    'Enalapril',
    'IECA',
    'hipertension; insuficiencia cardiaca'
  ),
  (
    'drug-losartan',
    'MED-LOSARTAN',
    'Losartan',
    'ARA-II',
    'hipertension; nefroproteccion'
  ),
  (
    'drug-acetaminophen',
    'MED-ACETAMINOPHEN',
    'Paracetamol',
    'Anilida',
    'dolor; fiebre'
  );

INSERT OR IGNORE INTO dosage_guides (
  id,
  drug_id,
  population,
  dose_min,
  dose_max,
  unit,
  frequency,
  route,
  special_notes
) VALUES
  (
    'dose-ibuprofen-adult',
    'drug-ibuprofen',
    'adult',
    400,
    600,
    'mg',
    'cada 6 a 8 horas',
    'VO',
    'Usar la menor dosis efectiva durante el menor tiempo posible.'
  ),
  (
    'dose-acetaminophen-adult',
    'drug-acetaminophen',
    'adult',
    500,
    1000,
    'mg',
    'cada 6 a 8 horas',
    'VO',
    'No exceder la dosis maxima diaria.'
  );

INSERT OR IGNORE INTO drug_interactions (
  id,
  drug_a_id,
  drug_b_id,
  severity,
  clinical_effect,
  management
) VALUES
  (
    'interaction-ibuprofen-warfarin',
    'drug-ibuprofen',
    'drug-warfarin',
    'severe',
    'Mayor riesgo de sangrado gastrointestinal por combinacion de AINE y anticoagulante.',
    'Evitar AINEs si es posible; preferir paracetamol y monitorizar signos de sangrado.'
  ),
  (
    'interaction-ibuprofen-lithium',
    'drug-ibuprofen',
    'drug-lithium',
    'severe',
    'Los AINE pueden reducir la eliminacion renal de litio y aumentar toxicidad.',
    'Evitar uso conjunto o controlar niveles de litio y funcion renal.'
  ),
  (
    'interaction-ibuprofen-methotrexate',
    'drug-ibuprofen',
    'drug-methotrexate',
    'severe',
    'Los AINE pueden aumentar toxicidad por metotrexato, especialmente en dosis altas.',
    'Usar con precaucion; controlar hemograma y funcion renal.'
  ),
  (
    'interaction-ibuprofen-aspirin',
    'drug-ibuprofen',
    'drug-aspirin',
    'moderate',
    'El ibuprofeno puede interferir con el efecto antiagregante de aspirina.',
    'Separar tomas o elegir otro analgesico en pacientes con aspirina cardioprotectora.'
  ),
  (
    'interaction-ibuprofen-enalapril',
    'drug-ibuprofen',
    'drug-enalapril',
    'moderate',
    'AINEs pueden reducir efecto antihipertensivo y aumentar riesgo renal.',
    'Evitar uso prolongado; monitorizar presion arterial, creatinina y potasio.'
  ),
  (
    'interaction-ibuprofen-losartan',
    'drug-ibuprofen',
    'drug-losartan',
    'moderate',
    'AINEs pueden reducir efecto antihipertensivo y aumentar riesgo renal.',
    'Evitar uso prolongado; monitorizar presion arterial, creatinina y potasio.'
  );
