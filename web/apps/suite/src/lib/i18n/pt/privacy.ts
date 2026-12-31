import { AGENTS, DROP_TURN, LIVE } from "../../flags";
import type { Policy } from "../types";

/** Keep this in step with what the tools really do. */
export const privacy: Policy = {
  title: "Seus arquivos ficam com você",
  lead: LIVE
    ? "As ferramentas trabalham no seu navegador. Só guardamos o que você decide colocar no ar: códigos editáveis e páginas."
    : "As ferramentas trabalham no seu navegador. Suas fotos, documentos, conversas e códigos não são enviados ao Holi.",
  parts: [
    ["O que acontece com seus arquivos", "Quando você abre um arquivo, seu navegador o lê na memória e seu próprio aparelho faz o trabalho. O resultado vai direto para seus downloads. Tirar um fundo, buscar rostos e copiar o texto de uma folha funciona igual: a ferramenta é baixada no seu navegador e o arquivo fica no seu aparelho. Nunca recebemos o arquivo, seu nome ou seu conteúdo." + (LIVE ? " A exceção é o logo de um código editável ou a foto de uma página: essa imagem, já reduzida, é guardada no nosso servidor." : "")],
    ["O que fica neste navegador", "Os códigos que você salva, o último código e a última lista em que trabalhou, suas gravações de tela, câmera e voz até você apagar, os últimos doze textos que transcreveu, os currículos que escreve, com sua foto, até você apagar, suas últimas listas de crachás e etiquetas com o desenho, seus ajustes e, só se você pedir, suas assinaturas de PDF. Um arquivo escolhido na página inicial espera aqui até a ferramenta abri-lo, e então é apagado. Quando um arquivo compactado é grande, o que você extrai espera no espaço privado deste navegador e é apagado na próxima vez que você usar ZIP depois de fechar essa aba. As senhas dos seus compactados nunca são guardadas. Se você escreve a senha de um Wi-Fi em um código, ela também fica ali. Em um computador compartilhado, exclua seus códigos, gravações e documentos ou limpe os dados do site ao terminar."],
    ["O que o servidor pode ver", "A Cloudflare entrega as páginas. Como em qualquer site, ela pode ver seu endereço IP, a hora, a página que você pediu e detalhes técnicos do seu navegador. Também pode ver quais partes de uma ferramenta seu navegador baixa, por exemplo o leitor de texto em português ou em inglês de Digitalizar e Comparar, o que tira o fundo de pessoas ou de objetos em Imagem, ou o que passa a voz para texto em Transcrever. Isso dá uma ideia do que você usa, mas nunca inclui suas fotos, seus documentos ou o resultado."],
    ["Câmera, microfone e tela", "Só ligam quando você pede: a câmera para ler um código, digitalizar uma folha ou gravar você, e o microfone para gravar sua voz. Ao ler códigos nada é gravado, e as folhas digitalizadas ficam na memória até você fechar a aba. Suas gravações são feitas e editadas no seu aparelho e nunca chegam a nós. O botão Tirar foto abre a câmera do seu celular e entrega a foto só a esta página."],
    ...(LIVE
      ? [
          ["Códigos editáveis e páginas", "Quando você salva um código editável ou publica uma página, nosso servidor na Cloudflare guarda para onde ele leva ou o que a página diz, seu desenho, seu nome e pasta, seu fuso horário e suas regras. Qualquer pessoa com o código ou o link pode ver para onde leva e a página. Os códigos fixos ficam no seu navegador."],
          ["Sua chave", "Você edita seus códigos com uma chave secreta criada no seu navegador, sem conta nem e-mail. Ela fica neste navegador e nosso servidor só tem sua impressão digital, então não podemos recuperá-la. Se você a troca ou junta com outra, guardamos a impressão da anterior para que não volte a servir."],
          ["Quando alguém abre um código editável", "Somamos um a um total por dia, país e tipo de aparelho. Não guardamos o endereço IP nem nada que identifique a visita. Para evitar fraudes, perguntamos ao serviço de segurança da Cloudflare se o domínio do seu link é perigoso. Se alguém denuncia um código, guardamos o que a pessoa escrever."],
          ["Excluir", "Se você exclui um código editável ou uma página, apagamos o conteúdo e os totais. Só mantemos o endereço curto, para nunca dá-lo a outra pessoa, e as denúncias que tenha recebido. A Cloudflare pode ter um backup por até 30 dias."],
        ]
      : []),
    ...(AGENTS
      ? [["Se você conecta um assistente", "Só se você permitir, um assistente como o Claude ou o ChatGPT pode ver seus códigos editáveis, suas páginas e seus totais de visitas, e criá-los ou mudá-los. O que ele lê chega à empresa que o faz, com suas próprias regras de privacidade. Nosso servidor repassa o que ele pede e não guarda a conversa. O assistente recebe uma permissão lacrada, não sua chave. Para tirá-la, desconecte o Holi no assistente ou troque sua chave em Meus códigos."]]
      : []),
    ["Salas do Holi Drop", "O chat, os arquivos, as notas e as telas compartilhadas vão de um aparelho a outro, criptografados. Um servidor da Cloudflare apresenta os aparelhos: ele vê o código da sala, os endereços IP e a hora, mas não a senha, os nomes ou o conteúdo. " +
      (DROP_TURN
        ? "Se não há caminho direto, ou se você escolhe ocultar seu IP, um servidor da Cloudflare retransmite os dados criptografados sem conseguir lê-los. Se você não o oculta, as pessoas da sala também podem saber seu endereço IP, então convide só quem você conhece."
        : "As pessoas da sala também podem saber seu endereço IP, então convide só quem você conhece.") +
      " Se você sai ou fecha a página, o que compartilhou deixa de estar disponível."],
    ["Links para outros sites", "O mapa, as doações e os relatos só abrem se você tocar neles. O link do mapa leva as coordenadas encontradas no seu arquivo, então o OpenStreetMap as recebe se você abrir. Ao abrir um link lido de um código, esse site vê sua visita."],
    ["Contas, anúncios e rastreamento", "Não há contas, anúncios, análise de uso nem cookies de rastreamento."],
  ],
  ask: "Tem dúvidas ou algo não confere? ",
  report: "Conte para a gente aqui",
  note: "Os relatos no GitHub são públicos, então não inclua dados privados.",
  licenses: "Licenças de código aberto",
};
