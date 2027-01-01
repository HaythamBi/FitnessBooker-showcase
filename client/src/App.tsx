import { Switch, Route } from "wouter";
import { useUser } from "./hooks/use-user";
import AuthPage from "./pages/AuthPage";
import CustomerDashboard from "./pages/CustomerDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import ProfilePage from "./pages/ProfilePage";
import { Loader2 } from "lucide-react";
import { ErrorBoundary } from "react-error-boundary";
import { t } from "@/lib/i18n";

function ErrorFallback({ error }: { error: Error }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <h1 className="text-2xl font-bold mb-2">{t.app.somethingWentWrong}</h1>
        <p className="text-muted-foreground mb-4">{error.message}</p>
        <button
          onClick={() => window.location.reload()}
          className="text-primary hover:underline"
        >
          {t.app.tryAgain}
        </button>
      </div>
    </div>
  );
}

function App() {
  const { user, isLoading } = useUser();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <ErrorBoundary FallbackComponent={ErrorFallback}>
      <Switch>
        <Route
          path="/"
          component={user.isAdmin ? AdminDashboard : CustomerDashboard}
        />
        <Route path="/profile" component={ProfilePage} />
        <Route>
          <div className="flex items-center justify-center min-h-screen">
            <div className="text-center">
              <h1 className="text-2xl font-bold mb-2">{t.app.pageNotFound}</h1>
              <p className="text-muted-foreground">
                {t.app.pageNotFoundDesc}
              </p>
            </div>
          </div>
        </Route>
      </Switch>
    </ErrorBoundary>
  );
}

export default App;
