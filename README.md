# Overview

Edubba Clone is a small medical reference project for CSE 310. The purpose is to
practice how a software engineer can model and display clinical information
using relational SQL, JavaScript, Node.js, JSON data, and browser DOM updates.

The application runs a local Node.js backend and a browser frontend. The user can
search medications, filter by drug class, open a medication profile page, and see
clinical information loaded from JSON.

Software Demo Video: https://www.youtube.com/watch?v=1Hb1FDhIw1Y

## Development Environment

- Visual Studio Code
- Git / GitHub
- Node.js 24
- JavaScript ES modules
- HTML and CSS
- Fuse.js for fuzzy search
- SQLite for the first SQL sprint

## How To Run

From the project root:

```bash
npm start
```

Then open:

```text
http://localhost:3000
```

To run the automated checks:

```bash
npm test
```

## Current Features

- Local Node.js server for frontend and API routes.
- `medications.json` with 5 sample medications imported from the private Medex
  reference project.
- Search-first UI inspired by the real Medex project.
- Reusable `layout.js` module for the app header, module navigation, user
  summary, mobile hamburger menu, and footer.
- Desktop/laptop header shows modules inline; smaller screens collapse modules
  into a hamburger menu.
- Responsive layout for phone, tablet, and desktop screen sizes.
- Voice search, barcode scan, and filter buttons prepared for future sprints.
- Intelligent fuzzy search, so a typo like `paracetal` can still find
  `Paracetamol`.
- Medication cards that open a separate profile page.
- Medication profile with identifiers, indications, contraindications,
  mechanism, posology, adverse effects, and interactions.
- Long medication sections use `Mostrar mas` / `Mostrar menos`.
- CIE-11 diagnosis hierarchy is still processed with recursion for the module
  requirement, but it is not shown as a main UI section.

## Project Structure

```text
.
|-- index.html
|-- medication.html
|-- script.js
|-- detail.js
|-- layout.js
|-- style.css
|-- server.mjs
|-- medications.json
|-- diagnoses.json
|-- package.json
|-- sql
|   |-- schema.sql
|   `-- seed.sql
|-- src
|   `-- edubba-sql-demo.mjs
`-- tests
    |-- edubba-sql-demo.test.mjs
    `-- module2-data.test.mjs
```

## Useful Websites

- [Node.js Documentation](https://nodejs.org/api/)
- [Fuse.js Documentation](https://www.fusejs.io/)
- [SQLite Documentation](https://www.sqlite.org/docs.html)
- [CSE 310 Course Activities](https://byui-cse.github.io/cse310-ww-course/)

## Future Work

- Implement real voice search.
- Implement barcode scanning.
- Add more medications and stronger clinical data validation.
- Move from JSON samples to a production database when the course requires it.
