import { go } from '../../app/router';

export function NeedFrontal({ what }: { what: string }) {
  return (
    <div className="card stack" data-testid="need-frontal">
      <h2 className="display" style={{ fontSize: 26 }}>Primeiro, uma captura frontal</h2>
      <p className="small muted" style={{ margin: 0 }}>{what} depende de uma foto frontal válida. Ela é usada para medir proporções, simetria e pele.</p>
      <div>
        <button className="btn primary" onClick={() => go('meu-rosto')}>Ir para o estúdio de captura</button>
      </div>
    </div>
  );
}
