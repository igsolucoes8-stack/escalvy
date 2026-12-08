import { createClient } from '@/lib/supabase/server';
import AcceptForm from './AcceptForm';

export default async function ConvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <main className="center-page">
      <div className="auth-card">
        <div className="logo">E</div>
        <h1>Você foi convidado</h1>
        <p className="lead">
          Você entrou como <strong>{user?.email}</strong>. Para aceitar, o convite precisa ter sido enviado para este mesmo e-mail.
        </p>
        <AcceptForm token={token} />
      </div>
    </main>
  );
}
