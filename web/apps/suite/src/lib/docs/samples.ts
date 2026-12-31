import type { DocLang } from "./resume";

type Job = [title: string, org: string, place: string, from: [month: number, year: string], to: [month: number, year: string] | null, text: string];
/** The invented person of each language, with a name, a phone and a company that belong there. */
export interface Someone {
  person: [name: string, role: string, email: string, phone: string, place: string, links: string];
  profile: string;
  work: Job[];
  study: Job[];
  skills: string;
  languages: [name: string, level: string][];
}
/** Spanish and English are in `sample.ts`. */
export const SOMEONE: Record<Exclude<DocLang, "es" | "en">, Someone> = {
  pt: {
    person: ["Mariana Alves Ribeiro", "Coordenadora de operações", "mariana.alves@exemplo.com.br", "(41) 5555-0142", "Curitiba, PR", "linkedin.com/in/mariana-alves-exemplo"],
    profile: "Coordeno equipes de estoque e entrega há sete anos. Gosto de organizar o que é feito à mão, medir e deixar funcionando sem mim.",
    work: [
      ["Coordenadora de operações", "Distribuidora Araucária", "Curitiba", [3, "2023"], null, "Coordeno 24 pessoas em dois turnos e três rotas de entrega.\nReduzi os atrasos nas entregas de 18% para 5% em um ano com um painel diário.\nNegociei com três fornecedores e economizei R$ 90 mil por ano em embalagens."],
      ["Supervisora de estoque", "Grupo Pinhais", "Pinhais", [8, "2019"], [2, "2023"], "Organizei o estoque de 4.200 produtos com códigos de barras.\nTreinei 15 pessoas novas; 12 continuam na empresa.\nReduzi o tempo de separação de um pedido de 40 para 22 minutos."],
      ["Auxiliar administrativa", "Papelaria Horizonte", "Colombo", [1, "2017"], [7, "2019"], "Cuidei de notas fiscais, pagamentos e atendimento a clientes de quatro lojas."],
    ],
    study: [["Bacharelado em Administração", "Universidade do Sul", "", [0, "2013"], [0, "2017"], ""]],
    skills: "Operação: estoque, rotas de entrega, indicadores, segurança\nProgramas: Excel avançado, SAP, Power BI",
    languages: [["Português", "Nativo"], ["Inglês", "Intermediário avançado (B2)"]],
  },
  fr: {
    person: ["Camille Moreau", "Responsable des opérations", "camille.moreau@exemple.fr", "01 99 00 01 42", "Lyon", "linkedin.com/in/camille-moreau-exemple"],
    profile: "J’encadre des équipes d’entrepôt et de livraison depuis sept ans. J’aime organiser ce qui se fait à la main, le mesurer et le faire tourner sans moi.",
    work: [
      ["Responsable des opérations", "Distribution La Perle", "Lyon", [3, "2023"], null, "Encadrement de 24 personnes sur deux équipes et trois tournées de livraison.\nRetards de livraison ramenés de 18 % à 5 % en un an grâce à un tableau de bord quotidien.\nNégociation avec trois fournisseurs : 18 000 € économisés par an sur les emballages."],
      ["Cheffe d’équipe entrepôt", "Groupe Bellecour", "Villeurbanne", [8, "2019"], [2, "2023"], "Organisation du stock de 4 200 produits avec des codes-barres.\nFormation de 15 personnes, dont 12 travaillent toujours dans l’entreprise.\nTemps de préparation d’une commande réduit de 40 à 22 minutes."],
      ["Assistante administrative", "Papeterie Minerve", "Vénissieux", [1, "2017"], [7, "2019"], "Factures, paiements et accueil des clients de quatre magasins."],
    ],
    study: [["Licence d’administration économique et sociale", "Université du Rhône", "", [0, "2013"], [0, "2016"], ""]],
    skills: "Opérations : stocks, tournées de livraison, indicateurs, sécurité\nLogiciels : Excel avancé, SAP, Power BI",
    languages: [["Français", "Langue maternelle"], ["Anglais", "Intermédiaire avancé (B2)"]],
  },
  de: {
    person: ["Miriam Hoffmann", "Leiterin Logistik", "miriam.hoffmann@beispiel.de", "030 23125 142", "Berlin", "linkedin.com/in/miriam-hoffmann-beispiel"],
    profile: "Seit sieben Jahren leite ich Teams in Lager und Auslieferung. Ich ordne gern, was von Hand läuft, messe es und bringe es dazu, auch ohne mich zu funktionieren.",
    work: [
      ["Leiterin Logistik", "Perlen Vertrieb GmbH", "Berlin", [3, "2023"], null, "Leitung von 24 Personen in zwei Schichten und auf drei Liefertouren.\nVerspätete Lieferungen in einem Jahr mit einer täglichen Übersicht von 18 % auf 5 % gesenkt.\nMit drei Lieferanten verhandelt und jährlich 18.000 € bei Verpackungen gespart."],
      ["Lagerleiterin", "Gruppe Nordlicht", "Potsdam", [8, "2019"], [2, "2023"], "Bestand von 4.200 Artikeln mit Barcodes organisiert.\n15 neue Mitarbeitende eingearbeitet, 12 sind noch im Unternehmen.\nBearbeitungszeit pro Bestellung von 40 auf 22 Minuten verkürzt."],
      ["Bürokauffrau", "Schreibwaren Minerva", "Berlin", [1, "2017"], [7, "2019"], "Rechnungen, Zahlungen und Kundenbetreuung für vier Filialen."],
    ],
    study: [["Bachelor of Arts, Betriebswirtschaftslehre", "Hochschule Spreetal", "", [0, "2013"], [0, "2016"], ""]],
    skills: "Betrieb: Lagerhaltung, Tourenplanung, Kennzahlen, Arbeitssicherheit\nProgramme: Excel (sehr gut), SAP, Power BI",
    languages: [["Deutsch", "Muttersprache"], ["Englisch", "Gute Kenntnisse (B2)"]],
  },
  it: {
    person: ["Martina Ferrari", "Responsabile operativa", "martina.ferrari@esempio.it", "02 5555 0142", "Milano", "linkedin.com/in/martina-ferrari-esempio"],
    profile: "Coordino squadre di magazzino e consegna da sette anni. Mi piace mettere in ordine ciò che si fa a mano, misurarlo e farlo funzionare anche senza di me.",
    work: [
      ["Responsabile operativa", "Distribuzione La Perla", "Milano", [3, "2023"], null, "Coordino 24 persone su due turni e tre giri di consegna.\nHo ridotto le consegne in ritardo dal 18% al 5% in un anno con un quadro giornaliero.\nHo trattato con tre fornitori, risparmiando 18.000 € l’anno sugli imballaggi."],
      ["Capo magazzino", "Gruppo Navigli", "Monza", [8, "2019"], [2, "2023"], "Ho organizzato un magazzino di 4.200 prodotti con i codici a barre.\nHo formato 15 nuove persone; 12 lavorano ancora in azienda.\nHo ridotto i tempi di preparazione di un ordine da 40 a 22 minuti."],
      ["Impiegata amministrativa", "Cartoleria Minerva", "Sesto San Giovanni", [1, "2017"], [7, "2019"], "Fatture, pagamenti e assistenza clienti per quattro negozi."],
    ],
    study: [["Laurea in Economia aziendale", "Università del Naviglio", "", [0, "2013"], [0, "2016"], ""]],
    skills: "Operatività: magazzino, giri di consegna, indicatori, sicurezza\nProgrammi: Excel avanzato, SAP, Power BI",
    languages: [["Italiano", "Madrelingua"], ["Inglese", "Intermedio superiore (B2)"]],
  },
};
