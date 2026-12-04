/**
 * Aviso de privacidade (LGPD) — fonte única, usada antes do consentimento (entrada) e depois (tela
 * Privacidade). O texto descreve o comportamento REAL do app: processamento no navegador, sem servidor
 * que receba fotos, armazenamento opcional cifrado, compartilhamento só por ação da pessoa.
 */
const ITEMS: { id: string; title: string; body: string }[] = [
  {
    id: 'finalidade',
    title: 'Finalidade',
    body: 'Suas fotos são usadas apenas para gerar o que você pedir: pontos de referência, medidas, análise de pele, simulações, projeção de envelhecimento e o relatório. Nada é usado para identificar você, comparar rostos ou treinar inteligência artificial.',
  },
  {
    id: 'processamento',
    title: 'Onde o processamento acontece',
    body: 'No seu aparelho. O modelo de visão roda dentro do navegador e o app não tem servidor que receba fotos ou resultados: a política de segurança do app bloqueia qualquer envio para outros endereços. O provedor de hospedagem apenas entrega os arquivos do app e pode registrar dados técnicos de acesso (como o endereço IP), como em qualquer site.',
  },
  {
    id: 'armazenamento',
    title: 'O que fica guardado',
    body: 'Por padrão, nada: fotos e resultados ficam só na memória e somem ao fechar a página. Se você ativar o armazenamento, eles ficam cifrados (AES-256-GCM) somente neste aparelho. Também ficam neste aparelho o registro do seu consentimento e a sua preferência de comunicação.',
  },
  {
    id: 'compartilhamento',
    title: 'Compartilhamento',
    body: 'Nunca é automático. Só acontece quando você exporta ou compartilha um arquivo — e, a cada vez, você escolhe se as fotos vão junto e para qual aplicativo (WhatsApp, e-mail…). Depois de enviado, o arquivo passa a seguir as regras do aplicativo escolhido e de quem o recebe.',
  },
  {
    id: 'exclusao',
    title: 'Exclusão e revogação',
    body: 'Você exclui uma foto em “Meu rosto” ou tudo em “Privacidade”: fotos, análises, cenários, dados cifrados, a chave de cifragem e a preferência de comunicação, revogando o consentimento.',
  },
  {
    id: 'exportacao',
    title: 'Acesso e portabilidade',
    body: 'Todas as medidas e resultados aparecem nas telas e no relatório, que pode ser baixado em PDF (com ou sem fotos, você escolhe a cada vez), impresso ou exportado em HTML e JSON. O JSON nunca inclui fotos. Os arquivos são gerados no seu aparelho.',
  },
  {
    id: 'limites',
    title: 'Limites',
    body: 'Uso por maiores de 18 anos. Os resultados são estimativas e simulações ilustrativas — não são avaliação médica nem previsão de resultado. Procedimentos exigem avaliação presencial por profissional habilitado.',
  },
];

export function PrivacyNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`privacy-notice ${compact ? 'compact' : ''}`} data-testid="privacy-notice">
      {ITEMS.map((it) => (
        <section key={it.id} className="pn-item" data-testid={`pn-${it.id}`}>
          <h3>{it.title}</h3>
          <p>{it.body}</p>
        </section>
      ))}
      <p className="tiny muted pn-rights">
        Seus direitos (LGPD, art. 18): confirmação e acesso, correção (marcação manual de pontos), eliminação, portabilidade
        (exportação) e revogação do consentimento — tudo disponível no próprio app, sem precisar pedir a ninguém.
      </p>
    </div>
  );
}
