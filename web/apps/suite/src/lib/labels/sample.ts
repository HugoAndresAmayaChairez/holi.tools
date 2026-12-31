import type { Lang } from "../i18n";

/** Invented lists, so the first screen shows a finished label. */
export const SAMPLES: Record<Lang, Record<"badges" | "labels" | "address", string[][]>> = {
  es: {
    badges: [
      ["Nombre", "Puesto", "Empresa", "Código"],
      ["Ana Sofía López", "Directora de arte", "Estudio Maíz", "HOLI-001"],
      ["Diego Ramírez", "Desarrollador", "Nube Norte", "HOLI-002"],
      ["María Fernanda de la Garza Villaseñor", "Coordinadora de logística", "Transportes del Bajío", "HOLI-003"],
      ["Luis Ortega", "Ponente", "Universidad del Sur", "HOLI-004"],
      ["Valeria Núñez", "Fotógrafa", "Independiente", "HOLI-005"],
      ["Tomás Peña", "Prensa", "Radio Centro", "HOLI-006"],
      ["Ximena Castro", "Voluntaria", "Equipo Holi", "HOLI-007"],
    ],
    labels: [
      ["Producto", "Presentación", "Precio", "Código"],
      ["Café de Chiapas", "Molido, 500 g", "$185.00", "750100000101"],
      ["Mermelada de higo", "Frasco de 250 g", "$92.00", "750100000102"],
      ["Miel de azahar", "Botella de 350 ml", "$120.00", "750100000103"],
      ["Chocolate de mesa", "Caja de 6 tablillas", "$78.00", "750100000104"],
      ["Salsa macha con cacahuate", "Frasco de 200 g", "$95.00", "750100000105"],
      ["Té de jamaica", "20 sobres", "$64.00", "750100000106"],
    ],
    address: [
      ["Nombre", "Calle", "Colonia", "Ciudad"],
      ["Ana Sofía López", "Av. del Maíz 222, int. 4", "Las Flores", "01234 Ciudad de México"],
      ["Diego Ramírez", "Calle Colibrí 45", "Centro", "44000 Guadalajara, Jalisco"],
      ["Papelería El Lápiz", "Blvd. del Sol 1200", "Santa Clara", "64000 Monterrey, Nuevo León"],
    ],
  },
  en: {
    badges: [
      ["Name", "Role", "Company", "Code"],
      ["Olivia Carter", "Art director", "Maple Studio", "HOLI-001"],
      ["Diego Ramírez", "Developer", "North Cloud", "HOLI-002"],
      ["Alexandra Montgomery-Fitzgerald", "Logistics coordinator", "Harbor Freight Partners", "HOLI-003"],
      ["Liam Walker", "Speaker", "Southern University", "HOLI-004"],
      ["Priya Shah", "Photographer", "Freelance", "HOLI-005"],
      ["Noah Bennett", "Press", "City Radio", "HOLI-006"],
      ["Grace Kim", "Volunteer", "Holi team", "HOLI-007"],
    ],
    labels: [
      ["Product", "Size", "Price", "Code"],
      ["Mountain coffee", "Ground, 16 oz", "$12.50", "750100000101"],
      ["Fig jam", "9 oz jar", "$6.90", "750100000102"],
      ["Orange blossom honey", "12 oz bottle", "$9.00", "750100000103"],
      ["Baking chocolate", "Box of 6 bars", "$5.80", "750100000104"],
      ["Chili crisp with peanuts", "7 oz jar", "$7.40", "750100000105"],
      ["Hibiscus tea", "20 bags", "$4.75", "750100000106"],
    ],
    address: [
      ["Name", "Street", "City"],
      ["Olivia Carter", "222 Maple Ave, Apt 4", "Springfield, IL 62700"],
      ["Diego Ramírez", "45 Hummingbird St", "Austin, TX 78700"],
      ["Pencil & Paper Co.", "1200 Sunny Blvd", "Portland, OR 97200"],
    ],
  },
};
