import { describe, expect, it } from "vitest";
import { english } from "./english";
import { guess, pieces, speakable } from "./pieces";
import { latin, spanish } from "./spanish";

describe("spanish", () => {
  it.each([
    ["El total es de $1,250.50 pesos, con IVA del 16%.", "El total es de mil doscientos cincuenta pesos con cincuenta centavos, con iva del dieciséis por ciento."],
    ["Cuesta $1.", "Cuesta un peso."],
    ["Son $2,000,000 MXN y 15 USD.", "Son dos millones de pesos y quince dólares."],
    ["Una inversión de $3.5 millones de pesos", "Una inversión de tres punto cinco millones de pesos"],
    ["Pagó 1.250,50 €", "Pagó mil doscientos cincuenta euros con cincuenta céntimos"],
    ["La junta es el 15/03/2026 a las 3:45 pm.", "La junta es el quince de marzo de dos mil veintiséis a las tres cuarenta y cinco pe eme."],
    ["El 2026-01-01 a las 13:00 hrs", "El primero de enero de dos mil veintiséis a las trece horas"],
    ["Llama al 33 1234 5678.", "Llama al treinta y tres, doce, treinta y cuatro, cincuenta y seis, setenta y ocho."],
    ["Escribe a ana@correo.com.", "Escribe a ana arroba correo punto com."],
    ["El Dr. Pérez vive en Av. Juárez núm. 128, Col. Centro.", "El doctor Pérez vive en avenida Juárez número ciento veintiocho, colonia Centro."],
    ["En el siglo XXI, Luis XIV y Juan Pablo II", "En el siglo veintiuno, Luis catorce y Juan Pablo segundo"],
    ["Isabel II y el capítulo IV", "Isabel segunda y el capítulo cuatro"],
    ["Había 200 personas, 21 niños y 1 hora", "Había doscientas personas, veintiún niños y una hora"],
    ["En 1998 y 2000", "En mil novecientos noventa y ocho y dos mil"],
    ["Mide 1.75 m y pesa 70 kg", "Mide uno punto setenta y cinco metros y pesa setenta kilos"],
    ["A 120 km/h con -5 °C", "A ciento veinte kilómetros por hora con menos cinco grados centígrados"],
    ["De 10-20 días, el 1er piso, 2ª vez", "De diez a veinte días, el primer piso, segunda vez"],
    ["El RFC, el IMSS y un PDF de la UNAM", "El erre efe ce, el ims y un pe de efe de la unam"],
    ["CONTRATO DE ARRENDAMIENTO", "contrato de arrendamiento"],
    ["Agrega 1/2 taza y 3/4 de leche", "Agrega un medio taza y tres cuartos de leche"],
    ["COVID-19 y hoja A4", "covid diecinueve y hoja A cuatro"],
    ["Los artículos 1, 2 y 100", "Los artículos uno, dos y cien"],
    ["Hay 101,000 casos y 31 mujeres", "Hay ciento un mil casos y treinta y una mujeres"],
  ])("%s", (text, said) => expect(spanish(text)).toBe(said));
  it("leaves no digit for the voice to guess", () => {
    for (const text of ["12:75", "192.168.1.1", "1,2,3", "00125", "4-4-2", "12345678901234567890", "3.14159", "24/7", "10:30-11:45", "1/2/3/4", "(2)", "5'", "a1b2c3", "1.000", "7.º", "33-1234-5678"]) expect(spanish(text), text).not.toMatch(/\d/);
  });
  it("speaks as in Latin America", () => {
    expect(latin("La cebolla, la cerveza y el zapato cruzaron la plaza.")).toBe("La sebolla, la servesa y el sapato crusaron la plasa.");
    expect(latin("Excelente acción en la piscina con pizza, chocolate y queso")).toBe("Ecselente acsión en la pisina con pitsa, chocolate y queso");
  });
});

describe("english", () => {
  it.each([
    ["The total is $1,250.50 due on March 15, 2026 at 3:45 pm.", "The total is one thousand two hundred fifty dollars and fifty cents due on March fifteenth, twenty twenty-six at three forty-five PM."],
    ["Dr. Smith lives at 128 Main St. and 45% agree.", "Doctor Smith lives at one hundred twenty-eight Main Street and forty-five percent agree."],
    ["In 1998, the 21st of 1,500", "In nineteen ninety-eight, the twenty-first of one thousand five hundred"],
    ["It weighs 2.5 kg, 5-10 days", "It weighs two point five kilograms, five to ten days"],
    ["On 12/31/2026 at 9:00", "On December thirty-first, twenty twenty-six at nine o'clock"],
  ])("%s", (text, said) => expect(english(text)).toBe(said));
});

describe("pieces", () => {
  const cut = (text: string) => pieces(text, "es-ES").map(({ from, to }) => text.slice(from, to));
  it("cuts by sentences and not in abbreviations", () => {
    expect(cut("El Dr. Pérez llegó tarde a la reunión del martes con su equipo. Nadie le reclamó nada porque todos venían igual.")).toEqual([
      "El Dr. Pérez llegó tarde a la reunión del martes con su equipo.", "Nadie le reclamó nada porque todos venían igual."]);
  });
  it("joins short ones and rests longer between paragraphs", () => {
    const text = "Hola. ¿Cómo estás? Yo muy bien, gracias.\n\nSegundo párrafo.";
    expect(cut(text)).toEqual(["Hola. ¿Cómo estás? Yo muy bien, gracias.", "Segundo párrafo."]);
    expect(pieces(text, "es-ES")[0].rest).toBeGreaterThan(0.5);
  });
  it("covers every word of a very long sentence", () => {
    const text = Array.from({ length: 200 }, (_, at) => `palabra${"abc"[at % 3]}${at % 9 === 8 ? "," : ""}`).join(" ");
    const parts = cut(text);
    expect(parts.join(" ")).toBe(text);
    expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(260);
  });
  it("joins the lines of a pasted paragraph and separates a list", () => {
    expect(cut("Esta es una línea larga de un párrafo pegado desde\nun PDF que venía cortado en dos renglones.")).toHaveLength(1);
    expect(cut("- Leche\n- Huevos\n- Pan")).toEqual(["- Leche", "- Huevos", "- Pan"]);
  });
  it("skips what cannot be said", () => {
    expect(cut("***\n\n———\n\n🙂")).toEqual([]);
    expect(speakable("¡Listo! 🎉 (de verdad)", "es-ES")).toBe("¡Listo!, de verdad.");
  });
  it("tells the language", () => {
    expect(guess("El perro de la casa come en el patio")).toBe("es");
    expect(guess("The dog of the house eats in the yard")).toBe("en");
    expect(guess("123")).toBeNull();
  });
});
