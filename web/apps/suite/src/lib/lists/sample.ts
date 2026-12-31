import { LANG } from "../i18n";

/** Two messy lists of people who do not exist. */
export const SAMPLE: { name: string; text: string }[] =
  LANG === "en"
    ? [
        { name: "fair.csv", text: "Name,Phone,Email,City\nANNA REED,(415) 555-0132,Anna.Reed@Gmial.com,Oakland\nmark  sloan,1 415 555 0178,mark@hotmail.con,Berkeley\nJulia Stone,4155550111,,Oakland\nPEDRO LUNA,415-555-01,pedro@example.com,San Jose\n" },
        { name: "website.csv", text: "E-mail,Full name,Cell phone,Signed up\nanna.reed@gmail.com,Anna Reed,415.555.0132,3/5/2026\njulia@example.com,julia stone,+1 415 555 0111,12/28/2026\nmark@hotmail.com,Marc Sloan,,2026-01-15\nivy@example.com,IVY CHEN,4155550199,31/12/2026\n" },
      ]
    : [
        { name: "feria.csv", text: "Nombre,Teléfono,Correo,Ciudad\nANA RUIZ PEÑA,(33) 1234-5678,Ana.Ruiz@Gmial.com,Guadalajara\nluis  de la torre,044 33 8765 4321,luis@hotmail.con,Zapopan\nMaría José Solís,3311223344,,Tequila\nPEDRO LUNA,33 5555 12,pedro@ejemplo.com,Tonalá\n" },
        { name: "pagina-web.csv", text: "E-mail,Nombre completo,Celular,Alta\nana.ruiz@gmail.com,Ana Ruiz Peña,+52 1 33 1234 5678,3/5/2026\nmajo@ejemplo.com,MARIA JOSE SOLIS,33-1122-3344,28 de diciembre de 2026\nluis@hotmail.com,Luiz de la Torre,,2026-01-15\neva@ejemplo.com,EVA SANTOS,5512345678,31/12/2026\n" },
      ];
