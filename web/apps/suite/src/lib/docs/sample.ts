import { newEntry, newSection, type DocLang, type Person, type Section } from "./resume";
import { SOMEONE, type Someone } from "./samples";

/** An invented person, to show the designs before anything is written. */
export function sample(lang: DocLang): { person: Person; sections: Section[] } {
  if (lang !== "es" && lang !== "en") return from(SOMEONE[lang]);
  const es = lang === "es";
  const work = (title: string, org: string, place: string, dates: [number, string, number, string, boolean?], text: string) =>
    newEntry({ title, org, place, fromMonth: dates[0], fromYear: dates[1], toMonth: dates[2], toYear: dates[3], now: !!dates[4], text });
  return {
    person: {
      name: "Mariana Robles Ortega",
      role: es ? "Coordinadora de operaciones" : "Operations coordinator",
      email: "mariana.robles@ejemplo.mx",
      phone: "33 5555 0142",
      place: "Guadalajara, Jalisco",
      links: "linkedin.com/in/mariana-robles-ejemplo",
    },
    sections: [
      newSection("profile", {
        text: es
          ? "Coordino equipos de almacén y reparto desde hace siete años. Me gusta ordenar lo que se hace a mano, medirlo y dejarlo funcionando sin mí."
          : "I have coordinated warehouse and delivery teams for seven years. I like to take what is done by hand, measure it and leave it running without me.",
      }),
      newSection("work", {
        entries: es
          ? [
              work("Coordinadora de operaciones", "Distribuidora La Perla", "Guadalajara", [3, "2023", 0, "", true], "Coordino a 24 personas en dos turnos y tres rutas de reparto.\nBajé las entregas tardías de 18 % a 5 % en un año con un tablero diario.\nNegocié con tres proveedores y ahorré 320,000 pesos al año en empaque."),
              work("Supervisora de almacén", "Grupo Tlaquepaque", "Tlaquepaque", [8, "2019", 2, "2023"], "Organicé el inventario de 4,200 productos con códigos de barras.\nCapacité a 15 personas nuevas; 12 siguen en la empresa.\nReduje el tiempo para surtir un pedido de 40 a 22 minutos."),
              work("Auxiliar administrativa", "Papelería Minerva", "Zapopan", [1, "2017", 7, "2019"], "Llevé facturas, pagos y atención a clientes de cuatro sucursales."),
            ]
          : [
              work("Operations coordinator", "Distribuidora La Perla", "Guadalajara, Mexico", [3, "2023", 0, "", true], "Coordinate 24 people across two shifts and three delivery routes.\nCut late deliveries from 18% to 5% in one year with a daily board.\nNegotiated with three suppliers and saved 320,000 pesos a year on packaging."),
              work("Warehouse supervisor", "Grupo Tlaquepaque", "Tlaquepaque, Mexico", [8, "2019", 2, "2023"], "Organized an inventory of 4,200 products with barcodes.\nTrained 15 new people; 12 still work there.\nReduced the time to fill an order from 40 to 22 minutes."),
              work("Office assistant", "Papelería Minerva", "Zapopan, Mexico", [1, "2017", 7, "2019"], "Handled invoices, payments and customers for four stores."),
            ],
      }),
      newSection("study", {
        entries: [
          work(es ? "Licenciatura en Administración" : "Bachelor’s degree in Business Administration", es ? "Universidad de Guadalajara" : "University of Guadalajara", "", [0, "2013", 0, "2017"], ""),
        ],
      }),
      newSection("skills", {
        text: es
          ? "Operación: inventarios, rutas de reparto, indicadores, seguridad\nProgramas: Excel avanzado, SAP, Power BI"
          : "Operations: inventory, delivery routes, metrics, safety\nSoftware: advanced Excel, SAP, Power BI",
      }),
      newSection("languages", {
        entries: es
          ? [newEntry({ title: "Español", org: "Lengua materna" }), newEntry({ title: "Inglés", org: "Intermedio alto (B2)" })]
          : [newEntry({ title: "Spanish", org: "Native" }), newEntry({ title: "English", org: "Upper intermediate (B2)" })],
      }),
    ],
  };
}
function from({ person, profile, work, study, skills, languages }: Someone): { person: Person; sections: Section[] } {
  const [name, role, email, phone, place, links] = person;
  const entries = (jobs: Someone["work"]) => jobs.map(([title, org, place, [fromMonth, fromYear], to, text]) =>
    newEntry({ title, org, place, fromMonth, fromYear, toMonth: to?.[0] ?? 0, toYear: to?.[1] ?? "", now: !to, text }));
  return {
    person: { name, role, email, phone, place, links },
    sections: [
      newSection("profile", { text: profile }),
      newSection("work", { entries: entries(work) }),
      newSection("study", { entries: entries(study) }),
      newSection("skills", { text: skills }),
      newSection("languages", { entries: languages.map(([title, org]) => newEntry({ title, org })) }),
    ],
  };
}
