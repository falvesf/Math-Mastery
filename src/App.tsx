import { BrowserRouter as Router, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import React from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TenantProvider, useTenant } from './contexts/TenantContext';
import { DialogProvider } from './contexts/DialogContext';
import PendingApprovalToasts from './components/PendingApprovalToasts';
import InstallPwaPrompt from './components/InstallPwaPrompt';
import AdminConsole from './components/AdminConsole';
import VirtualAssistant from './components/VirtualAssistant';
import LandingPage from './pages/LandingPage';
import Dashboard from './pages/Dashboard';
import AdminDashboard from './pages/AdminDashboard';
import QuestGameplayMobile from './pages/QuestGameplayMobile';
import LiveQuestAdmin from './pages/LiveQuestAdmin';
import LiveQuestStudent from './pages/LiveQuestStudent';
import PvpPage from './pages/PvpPage';
import ArcadePage from './pages/ArcadePage';
import GalaPresentation from './pages/GalaPresentation';
import GameModePage from './pages/GameModePage';
import ArenaAvatarPoC from './components/ArenaAvatarPoC';
import { Loader2 } from 'lucide-react';
import { supabase } from './lib/supabase';
import './App.css';

// Componente para proteger rotas privadas
const PrivateRoute = ({ children, requiredRole }: { children: React.ReactNode, requiredRole?: string }) => {
  const { currentUser, userData, loading } = useAuth();
  const { loading: tenantLoading } = useTenant();
  const [hasHierarchyRoles, setHasHierarchyRoles] = React.useState(false);

  // Verifica se o usuário possui alguma função de Hierarquia (user_roles) —
  // isso permite que alunos com função delegada acessem rotas de staff (ex: /admin).
  React.useEffect(() => {
    if (!userData?.uid) return;
    let active = true;
    setHasHierarchyRoles(false);
    Promise.resolve(
      supabase
        .from('user_roles')
        .select('role_id', { count: 'exact', head: true })
        .eq('user_id', userData.uid)
    )
      .then(({ count }) => { if (active) setHasHierarchyRoles(!!count && count > 0); })
      .catch(() => {});
    return () => { active = false; };
  }, [userData?.uid]);

  if (loading || tenantLoading) {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <Loader2 className="animate-spin" size={48} color="var(--gold-primary)" />
      </div>
    );
  }

  // Se não tem usuário, joga para o login
  if (!currentUser) return <Navigate to="/" />;

  // Sessão local existe, mas o perfil do usuário não pôde ser carregado (ex.: falha de rede/Supabase)
  if (!userData) {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center', padding: '2rem', minHeight: '100vh' }}>
        <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center', maxWidth: '480px', width: '100%' }}>
          <h2 style={{ color: 'var(--gold-primary)', marginBottom: '0.75rem', fontSize: '1.4rem' }}>
            Falha ao conectar ao servidor
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.55, marginBottom: '1.5rem' }}>
            Não foi possível carregar os dados da sua conta no Supabase. Verifique sua conexão ou tente novamente em instantes.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              onClick={() => window.location.reload()}
              style={{ padding: '0.65rem 1.4rem', background: 'var(--gold-primary)', color: '#111827', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 700 }}
            >
              Tentar novamente
            </button>
            <button
              onClick={() => supabase.auth.signOut().catch(() => {})}
              style={{ padding: '0.65rem 1.4rem', background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--text-secondary)', borderRadius: '8px', cursor: 'pointer' }}
            >
              Voltar ao login
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Usuários aguardando aprovação NÃO têm acesso a nada — exibe tela de espera
  if (userData?.role === 'pending_teacher' || userData?.role === 'pending_student') {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center', padding: '2rem' }}>
        <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center', maxWidth: '500px', width: '100%' }}>
          <Loader2 size={48} color="var(--gold-primary)" style={{ margin: '0 auto 1.5rem auto', display: 'block' }} />
          <h2 style={{ color: 'var(--gold-primary)', marginBottom: '1rem', fontSize: '1.8rem' }}>Aguardando Aprovação</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1.1rem', lineHeight: '1.6', marginBottom: '2rem' }}>
            Sua solicitação de acesso como <strong style={{ color: 'white' }}>{userData?.role === 'pending_teacher' ? 'Professor/Coordenador' : 'Aluno'}</strong> foi enviada com sucesso.<br /><br />
            Aguarde o administrador aprovar sua conta para ter acesso ao sistema.
          </p>
          <button
            onClick={() => supabase.auth.signOut()}
            style={{ padding: '0.75rem 2rem', background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--text-secondary)', borderRadius: '8px', cursor: 'pointer', fontSize: '1rem' }}
          >
            Sair
          </button>
        </div>
      </div>
    );
  }

  // Se exigiu uma função (ex: teacher) e o usuário não tem a role necessária:
  // permite acesso também para quem possui função de Hierarquia delegada
  // (o Painel Master mostra apenas o que a função tem permissão de ver).
  if (requiredRole && userData?.role !== requiredRole && userData?.role !== 'admin' && userData?.role !== 'superadmin') {
    if (!hasHierarchyRoles) {
      return <Navigate to="/dashboard" />;
    }
  }

  return children;
};

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route
        path="/dashboard"
        element={
          <PrivateRoute>
            <Dashboard />
          </PrivateRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <PrivateRoute requiredRole="teacher">
            <AdminDashboard />
          </PrivateRoute>
        }
      />
      <Route
        path="/quest/:questId"
        element={
          <PrivateRoute>
            <QuestGameplayMobile />
          </PrivateRoute>
        }
      />
      <Route
        path="/live-admin/:sessionId"
        element={
          <PrivateRoute requiredRole="teacher">
            <LiveQuestAdmin />
          </PrivateRoute>
        }
      />
      <Route
        path="/live/:sessionId"
        element={
          <PrivateRoute>
            <LiveQuestStudent />
          </PrivateRoute>
        }
      />
      <Route
        path="/pvp/:matchId"
        element={
          <PrivateRoute>
            <PvpPage />
          </PrivateRoute>
        }
      />
      <Route
        path="/gala"
        element={
          <PrivateRoute requiredRole="teacher">
            <GalaPresentation />
          </PrivateRoute>
        }
      />
      <Route
        path="/game/:mode"
        element={
          <PrivateRoute>
            <GameModePage />
          </PrivateRoute>
        }
      />
      {/* PoC temporária: arena Three 0.156 + boneco skinview3d nativo */}
      <Route path="/poc-arena" element={<PrivateRoute><ArenaAvatarPoC /></PrivateRoute>} />
      <Route path="/arcade" element={<PrivateRoute><ArcadePage /></PrivateRoute>} />

      {/* Compatibilidade com links antigos do repositório /Math-Mastery */}
      <Route path="/Math-Mastery/admin" element={<Navigate to="/admin" replace />} />
      <Route path="/Math-Mastery/dashboard" element={<Navigate to="/dashboard" replace />} />
      <Route path="/Math-Mastery/*" element={<Navigate to="/" replace />} />
      {/* Rota coringa para redirecionar URLs desconhecidas */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  React.useEffect(() => {
    const theme = localStorage.getItem('appTheme') || 'default';
    document.body.setAttribute('data-theme', theme);

    // Carrega o registro GLOBAL de transforms de itens (Debug 3D compartilhado
    // entre todos os tenants, para itens idênticos não ficarem "voando").
    import('./lib/itemTransforms').then(({ loadGlobalItemTransforms }) => {
      loadGlobalItemTransforms().catch(() => {});
    });

    if (theme.startsWith('user_')) {
      import('./lib/supabase').then(({ supabase }) => {
        supabase.from('user_themes').select('data').eq('id', theme).single().then(({ data }) => {
          if (data) {
            import('./lib/theme').then(({ applyCustomTheme }) => {
              try { applyCustomTheme(data.data as any); } catch(e) {}
            });
          }
        });
      });
    } else if (theme.startsWith('global_') || localStorage.getItem('appThemeType') === 'global') {
      import('./lib/supabase').then(({ supabase }) => {
        supabase.from('system_collections').select('data').eq('id', theme).single().then(({ data }) => {
          if (data) {
            import('./lib/theme').then(({ applyCustomTheme }) => {
              try { applyCustomTheme(data.data as any); } catch(e) {}
            });
          }
        });
      });
    } else if (theme.startsWith('custom_')) {
      const customData = localStorage.getItem('currentCustomThemeData');
      if (customData) {
        import('./lib/theme').then(({ applyCustomTheme }) => {
          try { applyCustomTheme(JSON.parse(customData)); } catch(e) {}
        });
      }
    }
  }, []);

  return (
    <Router basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <TenantProvider>
          <DialogProvider>
            <ImpersonationBanner />
            <AppRoutes />
            <StaffApprovalNotifications />
            <InstallPwaPrompt />
            <AdminConsole />
            <VirtualAssistant />
          </DialogProvider>
        </TenantProvider>
      </AuthProvider>
    </Router>
  );
}

function ImpersonationBanner() {
  const { userData, impersonatingId, exitImpersonation } = useAuth();
  const navigate = useNavigate();

  if (!impersonatingId || !userData) return null;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 9999999,
      background: 'linear-gradient(90deg, #0f766e, #065f46)',
      color: 'white',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '1rem',
      padding: '0.5rem 1rem',
      fontSize: '0.85rem',
      fontWeight: 'bold',
      boxShadow: '0 2px 12px rgba(0,0,0,0.5)',
      flexWrap: 'wrap',
      textAlign: 'center'
    }}>
      <span>🕵️ Você está logado como <span style={{ textDecoration: 'underline' }}>{userData.name || userData.email}</span> ({userData.role}) — modo de suporte/verificação de bugs</span>
      <button
        onClick={async () => {
          await exitImpersonation();
          navigate('/admin');
        }}
        style={{
          background: '#fff',
          color: '#0f766e',
          border: 'none',
          padding: '0.35rem 1rem',
          borderRadius: '20px',
          cursor: 'pointer',
          fontWeight: 'bold',
          fontSize: '0.8rem'
        }}
      >
        Sair e voltar ao Admin
      </button>
    </div>
  );
}

function StaffApprovalNotifications() {
  const { userData } = useAuth();
  const isStaff = !!userData && ['admin', 'teacher', 'coordinator', 'superadmin'].includes(userData.role);
  return <PendingApprovalToasts isStaff={isStaff} />;
}

export default App;
