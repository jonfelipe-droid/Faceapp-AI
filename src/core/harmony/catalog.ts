/**
 * Catálogo de alternativas por objetivo estético. Informação educativa geral — NÃO é prescrição.
 * Sem doses, volumes, unidades ou marcas. Riscos listados são os relevantes e conhecidos, não exaustivos.
 */
import type { RegionId } from '../landmarks/anatomy';
import { INTERACTION_WEIGHTS } from '../simulation/interactionWeights';

export type ClinicalCategory = 'baixoImpacto' | 'naoInvasivo' | 'minimamenteInvasivo' | 'cirurgico' | 'dermatologico';

export const CATEGORY_TITLE: Record<ClinicalCategory | 'semIntervencao', string> = {
  baixoImpacto: 'Oportunidades de baixo impacto',
  naoInvasivo: 'Possibilidades de tratamento não invasivo',
  minimamenteInvasivo: 'Possibilidades de procedimentos minimamente invasivos',
  cirurgico: 'Possibilidades cirúrgicas',
  dermatologico: 'Cuidados dermatológicos',
  semIntervencao: 'Características que não precisam de intervenção',
};

export interface Alternative {
  category: ClinicalCategory;
  name: string;
  detail: string;
  reversible: boolean | null;
  risks: string[];
}

const HA_RISKS = ['Edema, hematoma e sensibilidade temporários', 'Assimetria ou irregularidades', 'Nódulos', 'Raro e grave: oclusão vascular (exige profissional treinado e conduta imediata)'];
const SURG_RISKS = ['Riscos anestésicos', 'Infecção e cicatrização desfavorável', 'Assimetria e necessidade de revisão', 'Recuperação de semanas a meses'];

export const ALTERNATIVES: Record<string, Alternative[]> = {
  chin: [
    { category: 'baixoImpacto', name: 'Contorno com maquiagem ou barba', detail: 'Luz e sombra no mento ou barba modelada podem equilibrar visualmente o terço inferior.', reversible: true, risks: [] },
    { category: 'minimamenteInvasivo', name: 'Preenchimento do mento (ácido hialurônico)', detail: 'Aumenta projeção/altura em mudanças pequenas a moderadas; reversível com enzima.', reversible: true, risks: HA_RISKS },
    { category: 'cirurgico', name: 'Mentoplastia (implante ou avanço ósseo)', detail: 'Para mudanças maiores ou definitivas. Discrepâncias de mordida pedem avaliação ortodôntica/ortognática.', reversible: false, risks: [...SURG_RISKS, 'Alteração temporária de sensibilidade do lábio inferior'] },
  ],
  jaw: [
    { category: 'baixoImpacto', name: 'Contorno com maquiagem ou barba', detail: 'Sombreamento sob a borda mandibular aumenta a definição percebida.', reversible: true, risks: [] },
    { category: 'naoInvasivo', name: 'Tecnologias de firmeza (radiofrequência, ultrassom microfocado)', detail: 'Podem melhorar flacidez leve; resultados graduais e variáveis.', reversible: null, risks: ['Desconforto, vermelhidão e edema temporários', 'Raro: queimaduras'] },
    { category: 'minimamenteInvasivo', name: 'Preenchimento ou bioestimulação do contorno mandibular', detail: 'Define ângulo e borda mandibular; bioestimuladores têm efeito gradual e não são reversíveis.', reversible: null, risks: HA_RISKS },
    { category: 'cirurgico', name: 'Implantes mandibulares, lipoaspiração submentoniana ou lifting cervicofacial', detail: 'Indicados conforme a causa (estrutura óssea, gordura ou flacidez).', reversible: false, risks: SURG_RISKS },
  ],
  contour: [
    { category: 'baixoImpacto', name: 'Avaliação de bruxismo/apertamento', detail: 'Hipertrofia do masseter pode estar ligada ao apertamento dental — avaliação odontológica.', reversible: true, risks: [] },
    { category: 'minimamenteInvasivo', name: 'Toxina botulínica no masseter', detail: 'Quando o alargamento é muscular; efeito temporário.', reversible: true, risks: ['Fraqueza mastigatória transitória', 'Assimetria do sorriso (rara)'] },
    { category: 'cirurgico', name: 'Cirurgia de contorno mandibular', detail: 'Raramente indicada; reservada a casos estruturais específicos.', reversible: false, risks: SURG_RISKS },
  ],
  malar: [
    { category: 'baixoImpacto', name: 'Iluminação malar com maquiagem', detail: 'Realce de luz sobre a maçã do rosto simula projeção.', reversible: true, risks: [] },
    { category: 'minimamenteInvasivo', name: 'Preenchimento malar ou bioestimuladores', detail: 'Repõe suporte do terço médio; pode suavizar a transição olheira–bochecha.', reversible: null, risks: HA_RISKS },
    { category: 'cirurgico', name: 'Implantes malares ou enxerto de gordura', detail: 'Mudanças estruturais ou definitivas.', reversible: false, risks: SURG_RISKS },
  ],
  cheek: [
    { category: 'minimamenteInvasivo', name: 'Preenchimento ou bioestimulação da bochecha', detail: 'Para perda de volume.', reversible: null, risks: HA_RISKS },
    { category: 'cirurgico', name: 'Remoção de gordura bucal (bichectomia)', detail: 'Irreversível; pode acentuar o aspecto de envelhecimento com o tempo — avaliar com cautela.', reversible: false, risks: [...SURG_RISKS, 'Aspecto encovado a longo prazo'] },
  ],
  lips: [
    { category: 'baixoImpacto', name: 'Cuidados e maquiagem labial', detail: 'Hidratação, contorno e cor alteram a percepção de volume.', reversible: true, risks: [] },
    { category: 'minimamenteInvasivo', name: 'Preenchimento labial (ácido hialurônico)', detail: 'Aumento gradual e conservador; reversível.', reversible: true, risks: HA_RISKS },
    { category: 'cirurgico', name: 'Lip lift (encurtamento do filtro)', detail: 'Para filtro longo com pouca exposição do vermelhão.', reversible: false, risks: [...SURG_RISKS, 'Cicatriz na base do nariz'] },
  ],
  rhinomodel: [
    { category: 'baixoImpacto', name: 'Contorno nasal com maquiagem', detail: 'Luz e sombra no dorso e na ponta.', reversible: true, risks: [] },
    { category: 'minimamenteInvasivo', name: 'Rinomodelação (preenchimento nasal)', detail: 'Só acrescenta volume: corrige depressões, sustenta discretamente a ponta, camufla pequenas gibas. Não reduz o nariz.', reversible: true, risks: [...HA_RISKS, 'Nariz é região de maior risco vascular para preenchedores'] },
    { category: 'cirurgico', name: 'Rinoplastia', detail: 'Única opção para reduzir giba, largura ou alterar estruturalmente a ponta.', reversible: false, risks: SURG_RISKS },
  ],
  rhinoplasty: [
    { category: 'cirurgico', name: 'Rinoplastia (estética e/ou funcional)', detail: 'Planejamento individual por cirurgião; avaliar também a respiração.', reversible: false, risks: [...SURG_RISKS, 'Alterações respiratórias'] },
    { category: 'minimamenteInvasivo', name: 'Rinomodelação como camuflagem', detail: 'Pode suavizar algumas irregularidades, mas não substitui a cirurgia para reduções.', reversible: true, risks: HA_RISKS },
  ],
  tearTrough: [
    { category: 'dermatologico', name: 'Avaliação do tipo de olheira', detail: 'Olheiras pigmentares ou vasculares respondem a despigmentantes, laser e cuidados — não a preenchimento.', reversible: true, risks: [] },
    { category: 'minimamenteInvasivo', name: 'Preenchimento do sulco lacrimal', detail: 'Técnica delicada para olheira por depressão; resultado depende da qualidade da pele.', reversible: true, risks: [...HA_RISKS, 'Edema persistente e tom azulado (efeito Tyndall)'] },
    { category: 'cirurgico', name: 'Blefaroplastia inferior com reposicionamento de gordura', detail: 'Quando há bolsas de gordura ou excesso de pele.', reversible: false, risks: SURG_RISKS },
  ],
  lidCheek: [
    { category: 'minimamenteInvasivo', name: 'Suporte malar e/ou preenchimento da transição', detail: 'Frequentemente tratada pelo suporte da região malar.', reversible: null, risks: HA_RISKS },
    { category: 'cirurgico', name: 'Blefaroplastia inferior', detail: 'Quando há bolsas ou flacidez da pálpebra.', reversible: false, risks: SURG_RISKS },
  ],
  brow: [
    { category: 'baixoImpacto', name: 'Design de sobrancelhas', detail: 'Modelagem dos pelos altera a percepção da altura e do arco.', reversible: true, risks: [] },
    { category: 'minimamenteInvasivo', name: 'Toxina botulínica (elevação lateral discreta)', detail: 'Efeito temporário e sutil.', reversible: true, risks: ['Assimetria temporária', 'Raro: queda de pálpebra transitória'] },
    { category: 'cirurgico', name: 'Lifting de sobrancelha / blefaroplastia superior', detail: 'Para ptose de sobrancelha ou excesso de pele.', reversible: false, risks: SURG_RISKS },
  ],
};

/** Mapa de dependências entre regiões (relações perceptivas e geométricas documentadas). */
export interface DependencyEdge {
  from: RegionId;
  to: RegionId;
  relation: string;
  basis: 'geometria' | 'percepção';
  /** peso numérico do acoplamento implementado (fração do efeito de origem); ausente = relação perceptiva/métrica */
  weight?: number;
  /** mecanismo quando há acoplamento numérico */
  mechanism?: 'sombreamento';
}

export const DEPENDENCIES: DependencyEdge[] = [
  { from: 'malar', to: 'infraorbital', relation: 'Suporte malar suaviza a transição olheira–bochecha', basis: 'percepção', weight: INTERACTION_WEIGHTS.malarToInfraorbitalShadow, mechanism: 'sombreamento' },
  { from: 'malar', to: 'nasolabial', relation: 'Projeção do terço médio reduz a sombra do sulco nasolabial', basis: 'percepção', weight: INTERACTION_WEIGHTS.malarToNasolabialShadow, mechanism: 'sombreamento' },
  { from: 'malar', to: 'cheek', relation: 'Desloca a distribuição de volume da bochecha', basis: 'geometria' },
  { from: 'malar', to: 'face', relation: 'Amplia a largura do terço médio e altera o formato do rosto', basis: 'geometria' },
  { from: 'chin', to: 'face', relation: 'Altera a altura do terço inferior e a convexidade do perfil', basis: 'geometria' },
  { from: 'chin', to: 'nose', relation: 'Queixo projetado reduz a dominância visual do nariz no perfil', basis: 'percepção' },
  { from: 'chin', to: 'lips', relation: 'Muda a relação lábio inferior–queixo (linha E)', basis: 'geometria' },
  { from: 'chin', to: 'jaw', relation: 'Modifica a continuidade do contorno mandibular anterior', basis: 'geometria' },
  { from: 'jaw', to: 'face', relation: 'Altera a largura da parte inferior e o formato do rosto', basis: 'geometria' },
  { from: 'jaw', to: 'cervical', relation: 'Define a separação entre mandíbula e pescoço', basis: 'percepção' },
  { from: 'nose', to: 'face', relation: 'Define a leitura do perfil (ângulos nasofrontal e nasolabial)', basis: 'geometria' },
  { from: 'nose', to: 'lips', relation: 'A rotação da ponta muda o ângulo nasolabial e a leitura do lábio superior', basis: 'geometria' },
  { from: 'nose', to: 'chin', relation: 'Nariz menos projetado equilibra o queixo no perfil', basis: 'percepção' },
  { from: 'lips', to: 'perioral', relation: 'Volume labial altera o filtro e a região perioral', basis: 'geometria' },
  { from: 'lips', to: 'chin', relation: 'Lábios projetados mudam a relação com o queixo no perfil', basis: 'geometria' },
  { from: 'brows', to: 'orbital', relation: 'Posição da sobrancelha muda a abertura visual do olhar', basis: 'percepção' },
  { from: 'infraorbital', to: 'malar', relation: 'Suavizar a olheira torna a transição com a região malar contínua', basis: 'percepção' },
  { from: 'cheek', to: 'malar', relation: 'Afinar a bochecha aumenta o contraste com a maçã do rosto', basis: 'percepção' },
];
