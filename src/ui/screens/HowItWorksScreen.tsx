import { go } from '../../app/router';
import { HowItWorks } from '../components/HowItWorks';

/** A mesma apresentação da primeira tela, acessível depois pelo botão "Como funciona" do topo. */
export function HowItWorksScreen() {
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Como funciona</div>
          <h1 className="display">Do seu rosto ao relatório, em 6 passos</h1>
          <p className="lede">Uma visão rápida do que o app faz com a sua foto — tudo no seu aparelho.</p>
        </div>
      </div>
      <HowItWorks onStart={() => go('meu-rosto')} startLabel="Ir para Meu rosto" startHint="Você pode rever esta apresentação a qualquer momento." />
    </div>
  );
}
