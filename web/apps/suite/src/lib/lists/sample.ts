import { LANG, type Lang } from "../i18n";

/** Two messy lists of people who do not exist. */
const SAMPLES: Record<Lang, { name: string; text: string }[]> = {
  en: [
        { name: "fair.csv", text: "Name,Phone,Email,City\nANNA REED,(415) 555-0132,Anna.Reed@Gmial.com,Oakland\nmark  sloan,1 415 555 0178,mark@hotmail.con,Berkeley\nJulia Stone,4155550111,,Oakland\nPEDRO LUNA,415-555-01,pedro@example.com,San Jose\n" },
        { name: "website.csv", text: "E-mail,Full name,Cell phone,Signed up\nanna.reed@gmail.com,Anna Reed,415.555.0132,3/5/2026\njulia@example.com,julia stone,+1 415 555 0111,12/28/2026\nmark@hotmail.com,Marc Sloan,,2026-01-15\nivy@example.com,IVY CHEN,4155550199,31/12/2026\n" },
  ],
  es: [
        { name: "feria.csv", text: "Nombre,Teléfono,Correo,Ciudad\nANA RUIZ PEÑA,(33) 1234-5678,Ana.Ruiz@Gmial.com,Guadalajara\nluis  de la torre,044 33 8765 4321,luis@hotmail.con,Zapopan\nMaría José Solís,3311223344,,Tequila\nPEDRO LUNA,33 5555 12,pedro@ejemplo.com,Tonalá\n" },
        { name: "pagina-web.csv", text: "E-mail,Nombre completo,Celular,Alta\nana.ruiz@gmail.com,Ana Ruiz Peña,+52 1 33 1234 5678,3/5/2026\nmajo@ejemplo.com,MARIA JOSE SOLIS,33-1122-3344,28 de diciembre de 2026\nluis@hotmail.com,Luiz de la Torre,,2026-01-15\neva@ejemplo.com,EVA SANTOS,5512345678,31/12/2026\n" },
  ],
  pt: [
    { name: "feira.csv", text: "Nome,Telefone,E-mail,Cidade\nANA SOUZA LIMA,(11) 91234-5678,Ana.Souza@Gmial.com,São Paulo\nluís  da silva,011 98765 4321,luis@hotmail.con,Osasco\nMaria José Rocha,11933224455,,Santos\nPEDRO LUNA,11 5555 12,pedro@exemplo.com,Campinas\n" },
    { name: "site.csv", text: "E-mail,Nome completo,Telefone,Cadastro\nana.souza@gmail.com,Ana Souza Lima,+55 11 91234 5678,3/5/2026\nmaju@exemplo.com,MARIA JOSE ROCHA,11 93322-4455,28 de dezembro de 2026\nluis@hotmail.com,Luiz da Silva,,2026-01-15\neva@exemplo.com,EVA SANTOS,21987654321,31/12/2026\n" },
  ],
  fr: [
    { name: "salon.csv", text: "Nom complet,Téléphone,E-mail,Ville\nANNE MARTIN,06.12.34.56.78,Anne.Martin@Gmial.com,Lyon\nlouis  de la tour,0687654321,louis@hotmail.con,Villeurbanne\nMarie-José Petit,+33 6 33 22 44 55,,Lyon\nPIERRE LUNE,06 55 12,pierre@exemple.fr,Bron\n" },
    { name: "site-web.csv", text: "E-mail,Nom et prénom,Téléphone,Inscription\nanne.martin@gmail.com,Anne Martin,0612345678,03/05/2026\nmajo@exemple.fr,MARIE-JOSE PETIT,06 33 22 44 55,28 décembre 2026\nlouis@hotmail.com,Loui de la Tour,,2026-01-15\neve@exemple.fr,EVE SIMON,0198765432,31/12/2026\n" },
  ],
  de: [
    { name: "messe.csv", text: "Name,Telefon,E-Mail,Ort\nANNA BECKER,030 / 23125678,Anna.Becker@Gmial.com,Berlin\nlukas  von der heide,0171 8765432,lukas@hotmail.con,Potsdam\nMaria Schäfer,+49 171 3322445,,Berlin\nPETER LUND,030 12,peter@beispiel.de,Hamburg\n" },
    { name: "webseite.csv", text: "E-Mail,Vor- und Nachname,Telefon,Angemeldet\nanna.becker@gmail.com,Anna Becker,+49 30 23125678,03.05.2026\nmaria@beispiel.de,MARIA SCHAEFER,0171-3322445,28. Dezember 2026\nlukas@hotmail.com,Lucas von der Heide,,2026-01-15\neva@beispiel.de,EVA SOMMER,089 98765432,31.12.2026\n" },
  ],
  it: [
    { name: "fiera.csv", text: "Nome e cognome,Telefono,E-mail,Città\nANNA RUSSO,347 123 4567,Anna.Russo@Gmial.com,Milano\nluigi  de santis,+39 3387654321,luigi@hotmail.con,Monza\nMaria Josè Greco,3331122334,,Milano\nPIETRO LUNA,333 12,pietro@esempio.it,Torino\n" },
    { name: "sito-web.csv", text: "E-mail,Nominativo,Telefono,Iscrizione\nanna.russo@gmail.com,Anna Russo,0039 347 1234567,03/05/2026\nmajo@esempio.it,MARIA JOSE GRECO,333-1122334,28 dicembre 2026\nluigi@hotmail.com,Luiggi De Santis,,2026-01-15\neva@esempio.it,EVA SERRA,02 98765432,31/12/2026\n" },
  ],
};
export const SAMPLE = SAMPLES[LANG];
