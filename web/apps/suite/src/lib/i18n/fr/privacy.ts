import { AGENTS, DROP_TURN, LIVE } from "../../flags";
import type { Policy } from "../types";

/** Keep this in step with what the tools really do. */
export const privacy: Policy = {
  title: "Vos fichiers restent avec vous",
  lead: LIVE
    ? "Les outils travaillent dans votre navigateur. Nous gardons seulement ce que vous décidez de mettre en ligne : codes modifiables et pages."
    : "Les outils travaillent dans votre navigateur. Vos photos, documents, discussions et codes ne sont pas envoyés à Holi.",
  parts: [
    ["Ce qui arrive à vos fichiers", "Quand vous ouvrez un fichier, votre navigateur le lit en mémoire et votre propre appareil fait le travail. Le résultat va directement dans vos téléchargements. Supprimer un fond, trouver des visages et copier le texte d’une feuille fonctionnent de la même façon : l’outil est téléchargé dans votre navigateur et le fichier reste sur votre appareil. Nous ne recevons jamais le fichier, son nom ou son contenu." + (LIVE ? " L’exception est le logo d’un code modifiable ou la photo d’une page : cette image, déjà réduite, est gardée sur notre serveur." : "")],
    ["Ce qui reste dans ce navigateur", "Les codes que vous enregistrez, le dernier code et la dernière liste sur lesquels vous avez travaillé, vos enregistrements d’écran, de caméra et de voix jusqu’à ce que vous les supprimiez, les douze derniers textes transcrits, les CV que vous écrivez, avec leur photo, jusqu’à ce que vous les supprimiez, vos dernières listes de badges et d’étiquettes avec leur modèle, vos réglages et, seulement si vous le demandez, vos signatures de PDF. Un fichier choisi sur la page d’accueil attend ici que l’outil l’ouvre, puis il est effacé. Quand un fichier compressé est grand, ce que vous en extrayez attend dans l’espace privé de ce navigateur et est effacé la prochaine fois que vous utilisez ZIP après avoir fermé cet onglet. Les mots de passe de vos fichiers compressés ne sont jamais gardés. Si vous écrivez le mot de passe d’un Wi-Fi dans un code, il y reste aussi. Sur un ordinateur partagé, supprimez vos codes, enregistrements et documents ou effacez les données du site en partant."],
    ["Ce que le serveur peut voir", "Cloudflare fournit les pages. Comme pour tout site, il peut voir votre adresse IP, l’heure, la page demandée et des détails techniques de votre navigateur. Il peut aussi voir quelles parties d’un outil votre navigateur télécharge, par exemple le lecteur de texte français ou anglais de Scanner et Comparer, celui qui enlève le fond des personnes ou des objets dans Image, ou celui qui passe la voix en texte dans Transcrire. Cela donne une idée de ce que vous utilisez, mais n’inclut jamais vos photos, vos documents ou le résultat."],
    ["Caméra, micro et écran", "Ils ne s’allument que si vous le demandez : la caméra pour lire un code, scanner une feuille ou vous filmer, et le micro pour enregistrer votre voix. En lisant des codes, rien n’est enregistré, et les feuilles scannées restent en mémoire jusqu’à la fermeture de l’onglet. Vos enregistrements sont faits et montés sur votre appareil et ne nous parviennent jamais. Le bouton Prendre une photo ouvre l’appareil photo de votre téléphone et ne donne la photo qu’à cette page."],
    ...(LIVE
      ? [
          ["Codes modifiables et pages", "Quand vous enregistrez un code modifiable ou publiez une page, notre serveur chez Cloudflare garde sa destination ou ce que dit la page, son style, son nom et son dossier, votre fuseau horaire et ses règles. Toute personne qui a le code ou le lien peut voir sa destination et la page. Les codes fixes restent dans votre navigateur."],
          ["Votre clé", "Vous modifiez vos codes avec une clé secrète créée dans votre navigateur, sans compte ni e-mail. Elle est gardée dans ce navigateur et notre serveur n’en a que l’empreinte, nous ne pouvons donc pas la retrouver. Si vous la changez ou la réunissez avec une autre, nous gardons l’empreinte de l’ancienne pour qu’elle ne serve plus."],
          ["Quand quelqu’un ouvre un code modifiable", "Nous ajoutons un à un total par jour, pays et type d’appareil. Nous ne gardons ni l’adresse IP ni rien qui identifie la visite. Pour éviter les fraudes, nous demandons au service de sécurité de Cloudflare si le domaine de votre lien est dangereux. Si quelqu’un signale un code, nous gardons ce qu’il écrit."],
          ["Les supprimer", "Si vous supprimez un code modifiable ou une page, nous effaçons son contenu et ses totaux. Nous gardons seulement l’adresse courte, pour ne jamais la donner à quelqu’un d’autre, et les signalements reçus. Cloudflare peut avoir une sauvegarde pendant 30 jours au plus."],
        ]
      : []),
    ...(AGENTS
      ? [["Si vous connectez un assistant", "Seulement si vous l’autorisez, un assistant comme Claude ou ChatGPT peut voir vos codes modifiables, vos pages et leurs totaux de visites, et les créer ou les changer. Ce qu’il lit parvient à l’entreprise qui le fait, avec ses propres règles de confidentialité. Notre serveur transmet ce qu’il demande et ne garde pas la conversation. L’assistant reçoit une autorisation scellée, pas votre clé. Pour la retirer, déconnectez Holi dans l’assistant ou changez votre clé dans Mes codes."]]
      : []),
    ["Salons de Holi Drop", "Le chat, les fichiers, les notes et les écrans partagés vont d’un appareil à l’autre, chiffrés. Un serveur de Cloudflare met les appareils en relation : il voit le code du salon, leurs adresses IP et l’heure, mais pas le mot de passe, les noms ni le contenu. " +
      (DROP_TURN
        ? "S’il n’y a pas de chemin direct, ou si vous choisissez de masquer votre IP, un serveur de Cloudflare relaie les données chiffrées sans pouvoir les lire. Si vous ne la masquez pas, les personnes du salon peuvent aussi connaître votre adresse IP, n’invitez donc que des gens que vous connaissez."
        : "Les personnes du salon peuvent aussi connaître votre adresse IP, n’invitez donc que des gens que vous connaissez.") +
      " Si vous partez ou fermez la page, ce que vous avez partagé n’est plus disponible."],
    ["Liens vers d’autres sites", "La carte, les dons et les signalements ne s’ouvrent que si vous les touchez. Le lien de la carte contient les coordonnées trouvées dans votre fichier, OpenStreetMap les reçoit donc si vous l’ouvrez. En ouvrant un lien lu dans un code, ce site voit votre visite."],
    ["Comptes, publicité et suivi", "Il n’y a ni comptes, ni publicité, ni mesure d’audience, ni cookies de suivi."],
  ],
  ask: "Une question, ou quelque chose ne correspond pas ? ",
  report: "Dites-le-nous ici",
  note: "Les signalements sur GitHub sont publics, n’y mettez donc pas de données privées.",
  licenses: "Licences open source",
};
