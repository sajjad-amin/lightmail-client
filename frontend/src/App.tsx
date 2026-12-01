import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { fetchAccounts, fetchPublicConfig } from "@/lib/api";
import { resolveDefaultAccountSlot } from "@/lib/preferences";
import { LoginPage } from "@/pages/LoginPage";
import { MailShellPage } from "@/pages/MailShellPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
});

function AppRoutes() {
  const configQuery = useQuery({
    queryKey: ["public-config"],
    queryFn: fetchPublicConfig,
    staleTime: Infinity,
  });

  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: fetchAccounts,
    enabled: configQuery.isSuccess,
  });

  useEffect(() => {
    if (configQuery.data?.app_name) {
      document.title = configQuery.data.app_name;
    }
    const favUrl = configQuery.data?.favicon_url;
    if (favUrl) {
      let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      link.href = favUrl;
    }
  }, [configQuery.data?.app_name, configQuery.data?.favicon_url]);

  if (configQuery.isLoading || accountsQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (configQuery.isError || !configQuery.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4 text-sm text-destructive">
        Failed to load application configuration.
      </div>
    );
  }

  const config = configQuery.data;
  const accounts = accountsQuery.data ?? [];
  const basename = config.base_path || "/";
  const defaultSlot = resolveDefaultAccountSlot(accounts);
  const defaultTarget =
    defaultSlot !== null ? `/u/${defaultSlot}/#inbox` : "/login";

  return (
    <BrowserRouter basename={basename}>
      <Routes>
        <Route path="/" element={<Navigate to={defaultTarget} replace />} />
        <Route
          path="/login"
          element={<LoginPage config={config} accounts={accounts} />}
        />
        <Route
          path="/u/:slot"
          element={<MailShellPage config={config} accounts={accounts} />}
        />
        <Route path="*" element={<Navigate to={defaultTarget} replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppRoutes />
    </QueryClientProvider>
  );
}

export default App;
