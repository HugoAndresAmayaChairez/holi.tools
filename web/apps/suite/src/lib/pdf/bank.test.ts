import { describe, expect, it } from "vitest";
import { bankOf, cents, periodOf, readStatement, type Word } from "./bank";
import { csv } from "./sheet";

/** Invented statements drawn with fixed-width letters: the place of each word is its column. */
const page = (text: string, from = 0): Word[] =>
  text.split("\n").flatMap((line, row) => [...line.matchAll(/\S+/g)].map((found) => ({ text: found[0], x0: found.index * 5, x1: (found.index + found[0].length) * 5, y: from + row * 10, size: 8 })));
const brief = (text: string | string[]) => {
  const { accounts, ...rest } = readStatement([text].flat().map((one) => page(one)));
  return { ...rest, accounts: accounts.map(({ rows, ...one }) => ({ ...one, rows: rows.map((row) => [row.date, row.out, row.in, row.balance, row.mark ?? ""]), texts: rows.map((row) => row.text) })) };
};

const BBVA = `
 BBVA MEXICO, S.A., INSTITUCION DE BANCA MULTIPLE                      Periodo DEL 16/12/2025 AL 15/01/2026
 Saldo Anterior              15,200.00
 Saldo Final (+)             26,140.50
 Detalle de Movimientos Realizados
  FECHA                                                                                    SALDO
 OPER    LIQ     COD. DESCRIPCIÓN            REFERENCIA       CARGOS      ABONOS     OPERACIÓN   LIQUIDACIÓN
 20/DIC  20/DIC  T20 SPEI RECIBIDOBANORTE                               12,500.00
                 0123456 RENTA DE 1,000.00 DICIEMBRE
 20/DIC  21/DIC  N06 PAGO CUENTA DE TERCERO                    1,500.50              26,199.50    26,199.50
 05/ENE  05/ENE  S39 SERV BANCA INTERNET                          59.00              26,140.50    26,140.50
 Total de Movimientos
 TOTAL IMPORTE CARGOS       1,559.50       TOTAL MOVIMIENTOS CARGOS     2
 TOTAL IMPORTE ABONOS      12,500.00       TOTAL MOVIMIENTOS ABONOS     1`;

describe("money and dates", () => {
  it("reads amounts the way banks print them", () => {
    expect(["1,234.50", "$ 4 931.00".replace(" ", ""), "-59.00", "59.00-", ".50", "12", "1.234,00"].map(cents)).toEqual([123450, 493100, -5900, -5900, 50, null, null]);
  });
  it("finds the period", () => {
    expect(periodOf("PERIODO DEL 01-JUN-2026 AL 30-JUN-2026")).toEqual({ from: "2026-06-01", to: "2026-06-30" });
    expect(periodOf("DEL 01/MAYO/2026 AL 31/MAYO/2026")).toEqual({ from: "2026-05-01", to: "2026-05-31" });
    expect(periodOf("ESTADO DE CUENTA AL 28 DE FEBRERO DE 2026")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodOf("ESTADO DE CUENTA AL 15 DE ENERO DE 2026")).toEqual({ from: "2025-12-16", to: "2026-01-15" });
  });
  it("is not fooled by another bank in a transfer", () => expect(bankOf("BANCO MERCANTIL DEL NORTE SA SPEI BBVA MEXICO SPEI HSBC")).toBe("banorte"));
});

describe("statements", () => {
  it("reads BBVA across the new year, with balances only at the end of each day", () => {
    const made = brief(BBVA);
    expect(made.bank).toBe("bbva");
    expect(made.accounts).toHaveLength(1);
    expect(made.accounts[0]).toMatchObject({ opening: 1520000, closing: 2614050, check: "ok", out: 155950, in: 1250000 });
    expect(made.accounts[0].rows).toEqual([["2025-12-20", null, 1250000, null, ""], ["2025-12-20", 150050, null, 2619950, ""], ["2026-01-05", 5900, null, 2614050, ""]]);
    expect(made.accounts[0].texts[0]).toBe("T20 SPEI RECIBIDOBANORTE 0123456 RENTA DE 1,000.00 DICIEMBRE");
  });

  it("reads Banorte, with deposits first and two accounts in a file", () => {
    const made = brief(`
 BANCO MERCANTIL DEL NORTE S.A.     PERIODO DEL 01/Mayo/2026 AL 31/Mayo/2026
 FECHA      DESCRIPCIÓN / ESTABLECIMIENTO        MONTO DEL DEPOSITO    MONTO DEL RETIRO         SALDO
 01-MAY-26  SALDO ANTERIOR                                                                   1,000.00
 02-MAY-26  SPEI RECIBIDO, BCO:0012 BBVA MEXICO              500.00                          1,500.00
            CLAVE RASTREO 12345
 03-MAY-26  COMPRA TIENDA                                                      200.25        1,299.75
 INVERSION ENLACE
 FECHA      DESCRIPCIÓN / ESTABLECIMIENTO        MONTO DEL DEPOSITO    MONTO DEL RETIRO         SALDO
 01-MAY-26  SALDO ANTERIOR                                                                      10.00
 31-MAY-26  INTERES                                            1.00                             11.00`);
    expect(made.accounts.map(({ check, closing, rows }) => [check, closing, rows.length])).toEqual([["ok", 129975, 2], ["ok", 1100, 1]]);
  });

  it("reads Santander, with the amount on the last line of each movement and a total row", () => {
    const head = "  F E C H A   FOLIO    DESCRIPCION                              DEPOSITOS       RETIROS          SALDO";
    const made = brief([`
 BANCO SANTANDER MEXICO, S.A.   PERIODO DEL 01-JUN-2026 AL 30-JUN-2026
 DETALLE DE MOVIMIENTOS CUENTA DE CHEQUES
${head}
  31-MAY-2026          SALDO FINAL DEL PERIODO ANTERIOR                                          2,000.00
  02-JUN-2026 0001234  ABONO TRANSFERENCIA SPEI
                       DE JUAN PEREZ                               300.00                        2,300.00`, `
${head}
  15-JUN-2026 0000000  COMISION                                                    100.00        2,200.00
                       TOTAL                                       300.00          100.00        2,200.00
  DETALLES DE MOVIMIENTOS DINERO CRECIENTE`]);
    expect(made.accounts).toHaveLength(1);
    expect(made.accounts[0]).toMatchObject({ check: "ok", opening: 200000, closing: 220000, out: 10000, in: 30000 });
    expect(made.accounts[0].texts[0]).toBe("0001234 ABONO TRANSFERENCIA SPEI DE JUAN PEREZ");
  });

  it("reads Banamex, with dates without a year and balances now and then", () => {
    const made = brief(`
 BANCO NACIONAL DE MEXICO, S.A.  ESTADO DE CUENTA AL 31 DE AGOSTO DE 2026
 DETALLE DE OPERACIONES
 FECHA   CONCEPTO                                RETIROS       DEPOSITOS         SALDO
         SALDO ANTERIOR                                                       5,000.00
 03 AGO  PAGO RECIBIDO DE BBVA
         REFERENCIA 0123                                        1,000.00
         DEPOSITO EN EFECTIVO
         SUC 0870                                                 500.00      6,500.00
 10 AGO  CHEQUE COBRADO 0000051                   250.00                      6,250.00
 SALDO MINIMO REQUERIDO                                                       1,000.00`);
    expect(made.accounts[0]).toMatchObject({ check: "ok", closing: 625000 });
    expect(made.accounts[0].rows.map((row) => row[0])).toEqual(["2026-08-03", "2026-08-03", "2026-08-10"]);
    expect(made.accounts[0].texts.slice(0, 2)).toEqual(["PAGO RECIBIDO DE BBVA REFERENCIA 0123", "DEPOSITO EN EFECTIVO SUC 0870"]);
  });

  it("reads HSBC, which prints only the day and spaces out its amounts", () => {
    const made = brief(`
 HSBC MEXICO, S.A.    PERIODO DEL 01/07/2026 AL 31/07/2026
 Día  Descripción                 Referencia/Serial      Retiro/Cargo   Depósito/Abono           Saldo
      SALDO INICIAL                                                                          $ 1 000.00
 05   NETNM NOMINA 1Q JUL CON           111111                             $ 4 931.00       $ 5 931.00
 12   CGO TRANSFERENCIA SPEI            222222              $ 1,200.00                      $ 4 731.00`);
    expect(made.accounts[0]).toMatchObject({ check: "ok", closing: 473100 });
    expect(made.accounts[0].rows).toEqual([["2026-07-05", null, 493100, 593100, ""], ["2026-07-12", 120000, null, 473100, ""]]);
  });

  it("uses the balance to put right an amount read in the wrong column", () => {
    const made = brief(BBVA.replace("1,500.50              26,199.50", "         1,500.50     26,199.50"));
    expect(made.accounts[0].check).toBe("ok");
    expect(made.accounts[0].rows[1]).toEqual(["2025-12-20", 150050, null, 2619950, "fixed"]);
  });

  it("says so when a movement is missing", () => {
    const made = brief(BBVA.split("\n").filter((line) => !line.includes("T20 SPEI")).join("\n"));
    expect(made.accounts[0].check).toBe("bad");
    expect(made.accounts[0].why).toContain("rows");
    expect(made.accounts[0].why).toContain("totals");
  });

  it("never claims that it adds up without a balance to compare", () => {
    const made = brief(`
 FECHA       DESCRIPCION                    CARGOS     ABONOS
 01/05/2026  COMPRA                         100.00
 02/05/2026  DEPOSITO DE NOMINA DE LA EMPRESA QUE PAGA     50.00
 texto que hace que la pagina tenga letras suficientes para no parecer un escaneo de papel`);
    expect(made.accounts[0].check).toBe("unknown");
  });

  it("keeps a movement that names a street or a legal entity", () => {
    const made = brief(BBVA.replace("N06 PAGO CUENTA DE TERCERO", "N06 PASEO DE LA REFORMA 5"));
    expect(made.accounts[0].check).toBe("ok");
    expect(made.accounts[0].rows).toHaveLength(3);
  });

  const HEAD = " FECHA       DESCRIPCION                         CARGOS       ABONOS        SALDO";
  const OPEN = `
 PERIODO DEL 01/05/2026 AL 31/05/2026
${HEAD}
             SALDO ANTERIOR                                                1,000.00`;

  it("only claims a corrected column when the printed totals agree", () => {
    const made = brief(`${OPEN}\n 02/05/2026  COMPRA                                               100.00       900.00`);
    expect(made.accounts[0].rows[0]).toEqual(["2026-05-02", 10000, null, 90000, "fixed"]);
    expect(made.accounts[0].check).toBe("unknown");
  });

  it("reads thousands apart by a space", () => {
    const made = brief(`${OPEN}\n 02/05/2026  DEPOSITO                                           1 234.56     2 234.56`);
    expect(made.accounts[0].rows[0]).toEqual(["2026-05-02", null, 123456, 223456, ""]);
    expect(made.accounts[0].check).toBe("ok");
  });

  it("goes on in a page without header that starts with a movement without its date", () => {
    const made = brief([`${OPEN}\n 02/05/2026  COMPRA                              100.00                      900.00`, `
             OTRA COMPRA                          50.00
             DEVOLUCION                                         50.00
 03/05/2026  DEPOSITO                                          100.00     1,000.00`]);
    expect(made.accounts[0].rows.map((row) => row.slice(0, 3))).toEqual([["2026-05-02", 10000, null], ["2026-05-02", 5000, null], ["2026-05-02", null, 5000], ["2026-05-03", null, 10000]]);
    expect(made.accounts[0].texts).toEqual(["COMPRA", "OTRA COMPRA", "DEVOLUCION", "DEPOSITO"]);
  });

  it("also when that movement is the first one of its column", () => {
    const made = brief([`${OPEN}\n 02/05/2026  COMPRA                              100.00                      900.00`, `
             DEVOLUCION                                         50.00        950.00
 03/05/2026  COMPRA                               50.00                      900.00`]);
    expect(made.accounts[0].rows.map((row) => row.slice(0, 3))).toEqual([["2026-05-02", 10000, null], ["2026-05-02", null, 5000], ["2026-05-03", 5000, null]]);
    expect(made.accounts[0].check).toBe("ok");
  });

  it("does not take the closing balance of another account", () => {
    const table = (opening: string, amount: string) => `${HEAD}
             SALDO ANTERIOR                                                ${opening}
 02/05/2026  COMPRA                              ${amount}
 TOTAL`;
    const made = brief(` PERIODO DEL 01/05/2026 AL 31/05/2026   SALDO FINAL 900.00   SALDO FINAL 800.00\n${table("1,000.00", "200.00")}\n${table("1,000.00", "100.00")}`);
    expect(made.accounts.map((one) => one.check)).toEqual(["unknown", "unknown"]);
    const own = brief(` PERIODO DEL 01/05/2026 AL 31/05/2026\n${table("1,000.00", "200.00")}\n SALDO FINAL 900.00\n${table("1,000.00", "100.00")}\n SALDO FINAL 900.00`);
    expect(own.accounts.map((one) => one.check)).toEqual(["bad", "ok"]);
  });

  it("minds the sign of the balances in the summary", () => {
    const made = (closing: string) => brief(` PERIODO DEL 01/05/2026 AL 31/05/2026\n SALDO INICIAL $ 100.00\n SALDO FINAL ${closing}\n${HEAD}\n 02/05/2026  COMPRA                              150.00`).accounts[0];
    expect(made("$ -50.00")).toMatchObject({ closing: -5000, check: "ok" });
    expect(made("-$50.00").check).toBe("ok");
    expect(made("(50.00)").check).toBe("ok");
    expect(made("$ 50.00").check).toBe("bad");
  });

  it("does not claim balances when only the totals agree", () => {
    const made = brief(` PERIODO DEL 01/05/2026 AL 31/05/2026\n SALDO FINAL 77.00\n${HEAD}\n 02/05/2026  COMPRA CON TARJETA                  150.00\n             TOTAL                               150.00         0.00`);
    expect(made.accounts[0].check).not.toBe("ok");
  });

  it("tells a second date from a year, and a period without its first year", () => {
    const text = ` PERIODO DEL 16/12 AL 15/01/2026\n${HEAD.replace("FECHA", "DIA  ")}\n             SALDO ANTERIOR                                                1,000.00`;
    expect(periodOf("PERIODO DEL 16/12 AL 15/01/2026")).toEqual({ from: "2025-12-16", to: "2026-01-15" });
    expect(periodOf("DEL 16 DE DICIEMBRE AL 15 DE ENERO DE 2026")).toEqual({ from: "2025-12-16", to: "2026-01-15" });
    expect(periodOf("DEL 1 AL 31 DE MAYO DE 2026")).toEqual({ from: "2026-05-01", to: "2026-05-31" });
    const made = brief(`${text}\n 20          COMPRA                              100.00                      900.00\n 31 DIC 02 ENE  COMPRA                           100.00                      800.00`);
    expect(made.accounts[0].rows.map((row) => row[0])).toEqual(["2025-12-20", "2025-12-31"]);
    expect(made.accounts[0].texts[1]).toBe("COMPRA");
  });

  it("warns about movements after what looked like the end of the table", () => {
    const made = brief(`${OPEN}
 02/05/2026  COMPRA                              100.00                      900.00
 TOTAL PLAY TELECOMUNICACIONES
 03/05/2026  COMPRA                               50.00
 04/05/2026  DEPOSITO                                           50.00        900.00`);
    expect(made.accounts[0].why).toContain("skipped");
    expect(made.accounts[0].check).toBe("bad");
  });

  it("leaves out the foot of the page and tells a scan from a file without movements", () => {
    const words = [...page(BBVA.split("\n").slice(0, 9).join("\n")), ...page(" Este texto legal va al pie de la hoja y no es de nadie", 600)];
    expect(readStatement([words]).accounts[0].rows.at(-1)!.text).not.toContain("legal");
    expect(readStatement([[]]).trouble).toBe("scan");
    expect(readStatement([page("Este es un contrato con bastante texto. ".repeat(12))]).trouble).toBe("none");
  });

  it("tells a month without movements and a scan with misread amounts", () => {
    const quiet = page(`
 Banco Santander Mexico, S.A., Institucion de Banca Multiple
 PERIODO DEL 01-JUN-2026 AL 30-JUN-2026
 SALDO FINAL DEL PERIODO ANTERIOR:                          $500.00
 FECHA     FOLIO    DESCRIPCION          DEPOSITO      RETIRO      SALDO
                    TOTAL                    0.00        0.00
                         SALDO FINAL DEL PERIODO:           $500.00`);
    expect(readStatement([quiet]).trouble).toBe("empty");
    const guessed = page(`
 FECHA       DESCRIPCION                    CARGOS     ABONOS       SALDO
 01/05/2026  COMPRA                         100.00                $6.191.62
 02/05/2026  DEPOSITO DE NOMINA                         50.00     $1.493.271.76
 03/05/2026  OTRO DEPOSITO DE LA EMPRESA                70.00     $1.510.543.80`);
    expect(readStatement([guessed]).trouble).toBe("guessed");
  });

  it("leaves notes to the customer out of the last movement", () => {
    const made = readStatement([page(`${BBVA.split("\n").slice(0, 9).join("\n")}\n Estimado Cliente, su contrato cambio\n y puede consultarlo en la sucursal`)]);
    expect(made.accounts[0].rows.at(-1)!.text).not.toMatch(/Estimado|sucursal/);
  });
});

it("keeps formulas as text in CSV", () => {
  expect(csv({ head: ["a", "b"], rows: [["=1+1", { money: 150 }], ['di "hola", ya', null], ["x; =1", null]] })).toBe('\ufeffa,b\r\n\'=1+1,1.50\r\n"di ""hola"", ya",\r\nx; \'=1,\r\n');
});
