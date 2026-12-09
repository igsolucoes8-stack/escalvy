import type { Metadata } from 'next';
import LegalPage from '../LegalPage';

export const metadata: Metadata = { title: 'Termos de uso · Escalvy' };

export default function TermosPage() {
  return (
    <LegalPage title="Termos de uso" updated="9 de dezembro de 2026">
      <h2>1. O que é o Escalvy</h2>
      <p>O Escalvy é um sistema online para montar escalas de trabalho e conferir se elas respeitam as regras da jornada 5x2 (Emenda Constitucional 141/2026), a CLT e as regras que a própria empresa cadastrar.</p>

      <h2>2. É uma ferramenta de apoio</h2>
      <p>O sistema ajuda a montar e conferir a escala, mas não substitui contador, advogado trabalhista nem a convenção coletiva da sua categoria. A empresa continua responsável pela escala que publica e pelo cumprimento da lei. Confira sempre as regras na tela Regras antes de publicar.</p>

      <h2>3. Conta e acesso</h2>
      <p>Você é responsável pelos dados de acesso e pelas pessoas que convidar. Cada pessoa tem um papel (dono, administrador, RH, gerente ou funcionário) que define o que ela pode ver e alterar. Salários só aparecem para quem tem permissão.</p>

      <h2>4. Dados da sua empresa</h2>
      <p>Os dados cadastrados (equipe, turnos, escalas) pertencem à sua empresa. Ao cadastrar dados de funcionários, a empresa declara ter base legal para isso. Veja a Política de Privacidade.</p>

      <h2>5. Uso adequado</h2>
      <p>Não é permitido usar o sistema para fins ilegais, tentar acessar dados de outras empresas, sobrecarregar o serviço ou copiar o sistema.</p>

      <h2>6. Inteligência artificial</h2>
      <p>O recurso “Pedir à IA” interpreta pedidos escritos e propõe ajustes. O resultado pode conter erros; revise a escala antes de publicar. O sistema mostra sempre o que está fora da regra, mas a decisão final é sua.</p>

      <h2>7. Disponibilidade</h2>
      <p>Trabalhamos para manter o serviço no ar, mas ele pode ficar indisponível por manutenção ou por falhas fora do nosso controle. Não garantimos funcionamento ininterrupto.</p>

      <h2>8. Planos e pagamento</h2>
      <p>Os planos, preços e formas de pagamento serão informados antes da contratação. Durante a fase de testes o uso pode ser gratuito e sujeito a mudanças.</p>

      <h2>9. Encerramento</h2>
      <p>Você pode parar de usar o serviço e pedir a exclusão dos dados da empresa a qualquer momento. Podemos suspender contas que violem estes termos.</p>

      <h2>10. Mudanças e contato</h2>
      <p>Podemos atualizar estes termos e avisaremos dentro do sistema. Dúvidas: use o contato informado no site. Foro: o da comarca do domicílio do contratante, nos termos da lei.</p>
    </LegalPage>
  );
}
