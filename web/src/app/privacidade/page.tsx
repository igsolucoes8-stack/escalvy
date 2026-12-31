import type { Metadata } from 'next';
import LegalPage from '../LegalPage';

export const metadata: Metadata = { title: 'Privacidade · Escalvy' };

export default function PrivacidadePage() {
  return (
    <LegalPage title="Política de privacidade" updated="31 de dezembro de 2026">
      <p>Esta política explica quais dados o Escalvy trata e por quê, conforme a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018).</p>

      <h2>1. Quem faz o quê</h2>
      <p>Para os dados dos funcionários que a empresa cadastra, a empresa é a controladora e o Escalvy atua como operador, tratando os dados só para oferecer o serviço. Para os dados de acesso de quem usa o sistema (nome e e-mail), o Escalvy é o controlador.</p>

      <h2>2. Dados tratados</h2>
      <ul>
        <li><b>Conta:</b> nome, e-mail e senha (a senha é guardada de forma protegida e nunca vemos o texto original).</li>
        <li><b>Equipe:</b> nome, função, turno preferido, folgas fixas, sexo, data de nascimento, jornada contratada, e opcionalmente e-mail, telefone e salário. Sexo e data de nascimento são usados só para aplicar regras de lei (por exemplo, proteção da mulher, menor de idade, aprendiz).</li>
        <li><b>Escalas:</b> turnos, folgas, horas e histórico de alterações.</li>
        <li><b>Assistente:</b> quando você pede uma alteração à IA, guardamos o pedido, o que seria mudado (antes e depois) e se foi confirmado, para mostrar o histórico e permitir desfazer.</li>
      </ul>

      <h2>3. Para que usamos</h2>
      <p>Para montar, conferir e publicar escalas, calcular horas e custos estimados, enviar convites e avisos, e manter a segurança do sistema. Não vendemos dados e não usamos dados de funcionários para publicidade.</p>

      <h2>4. Com quem compartilhamos</h2>
      <ul>
        <li><b>Supabase</b> (banco de dados e login), com servidores no Brasil (São Paulo).</li>
        <li><b>Vercel</b> (hospedagem do site), processando em São Paulo.</li>
        <li><b>Resend</b> (envio de e-mails).</li>
        <li><b>Anthropic (Claude)</b>, quando você usa “Pedir à IA”: enviamos o texto do pedido, os nomes dos funcionários e dos turnos, a escala aberta (quem trabalha em cada dia e as horas por semana), os alertas de regra e as ausências por data já registradas (com o motivo, se você informou). Para responder à sua pergunta, a IA também pode consultar, só com o que o seu perfil de acesso já enxerga, o cadastro da equipe, outras escalas, regras, usuários e o histórico de ações. Salário, data de nascimento, e-mail e telefone só são enviados quando a pergunta pede essa informação. Senhas e códigos de convite nunca são enviados.</li>
      </ul>

      <h2>5. Segurança</h2>
      <p>Cada empresa só acessa os próprios dados (isolamento por empresa no banco). As conexões são criptografadas. Os acessos são limitados pelo papel de cada pessoa.</p>

      <h2>6. Por quanto tempo guardamos</h2>
      <p>Enquanto a conta existir. Ao encerrar, apagamos os dados da empresa em prazo razoável, salvo quando a lei exigir guarda por mais tempo.</p>

      <h2>7. Seus direitos</h2>
      <p>Você pode pedir acesso, correção, exclusão, portabilidade e informações sobre o tratamento dos seus dados. Funcionários devem pedir primeiro à própria empresa; nós ajudamos a empresa a atender.</p>

      <h2>8. Contato</h2>
      <p>Para exercer seus direitos ou tirar dúvidas, use o contato informado no site. O nome e o e-mail do encarregado de dados serão publicados aqui antes da abertura comercial.</p>
    </LegalPage>
  );
}
