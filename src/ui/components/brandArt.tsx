/**
 * Fotografia editorial do Aesthetic. A entrada e a jornada de privacidade usam FOTOGRAFIA real como elemento
 * editorial (nada de rostos geométricos ou esferas como protagonistas). Troque os arquivos em
 * src/assets/editorial/ quando houver novas fotografias licenciadas; o app não depende de nada externo.
 */
import type { Voice } from '../../app/voice';
import hero640 from '../../assets/editorial/hero-640.jpg';
import hero1086 from '../../assets/editorial/hero-1086.jpg';
import neutroPhoto from '../../assets/voice/neutro.jpg';
import masculinoPhoto from '../../assets/voice/masculino.jpg';
import femininoPhoto from '../../assets/voice/feminino.jpg';

const VOICE_PHOTO: Record<Voice, string> = { neutro: neutroPhoto, masculino: masculinoPhoto, feminino: femininoPhoto };

/** Retrato editorial (decorativo). `sizes` ajuda o navegador a escolher a versão leve no celular. */
export function EditorialPhoto({ className = '', sizes = '100vw', priority = false }: { className?: string; sizes?: string; priority?: boolean }) {
  return (
    <img
      className={`editorial-photo ${className}`}
      src={hero1086}
      srcSet={`${hero640} 640w, ${hero1086} 1086w`}
      sizes={sizes}
      alt=""
      width={1086}
      height={1448}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      {...(priority ? { fetchPriority: 'high' as const } : {})}
      draggable={false}
    />
  );
}

/** Fotografia da opção de comunicação (ilustra a escolha; não é foto da pessoa e nada é inferido dela). */
export function VoicePhoto({ voice }: { voice: Voice }) {
  return <img className="vo-photo" src={VOICE_PHOTO[voice]} alt="" width={260} height={260} loading="eager" decoding="async" draggable={false} />;
}
