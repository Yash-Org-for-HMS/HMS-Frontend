import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";
import { ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import GlobalStyles from "@mui/material/GlobalStyles";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { shouldRetryQuery } from "@/utils/queryRetry";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // One retry for network/5xx; none for 401/403/404 (they will not change).
      retry: shouldRetryQuery,
    },
  },
});

/**
 * Every weight the UI actually asks for.
 *
 * 800 was missing while the theme sets h1 and h2 to 800 and 131 places ask for
 * 800 or 900 by hand - so no file existed for the weight every page title uses.
 */
import "@fontsource/inter/300.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";

import { theme } from "./theme";
import "./i18n";
import App from "./App";
import ErrorBoundary from "@/components/ErrorBoundary";
import { installGlobalErrorHandlers } from "@/utils/errorReporting";
import { ToastProvider } from "@/providers/ToastContext";
import { ConfirmProvider } from "@/providers/ConfirmContext";

// Catch what React cannot: throws from event handlers and async callbacks,
// and promise rejections nobody handled. The ErrorBoundary only ever sees
// render-phase errors, so without this most real failures went unrecorded.
installGlobalErrorHandlers();

// A tab left open across a redeploy still asks for the old chunk filenames,
// which no longer exist, so the next page it opens fails to load. Reload once
// to pick up the new build; the timestamp stops a reload loop if the chunk is
// genuinely broken.
// The app kept in the browser (public/sw.js), so a desk can open or refresh it
// while the network is down. Built app only: in development Vite serves the
// files itself and a worker would get in its way.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => { /* no offline app; everything else works */ });
  });
}

window.addEventListener("vite:preloadError", (event) => {
  const KEY = "hms-chunk-reload-at";
  let last = 0;
  try { last = Number(sessionStorage.getItem(KEY)) || 0; } catch { /* storage blocked */ }
  if (Date.now() - last < 10_000) return;
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked */ }
  event.preventDefault();
  window.location.reload();
});

// Wrap the app in an error boundary keyed to the current route, so a render
// crash shows a contained fallback (not a blank screen) and navigating to
// another page clears it automatically.
function RoutedApp() {
  const location = useLocation();
  return (
    <ErrorBoundary resetKey={location.pathname}>
      <App />
    </ErrorBoundary>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {/* Always reserve the vertical scrollbar's space so switching between
            short and tall pages/tabs doesn't shift centered layouts sideways. */}
        <GlobalStyles
          styles={{
            html: { scrollbarGutter: "stable" },
            /**
             * Give Windows 10 a real weight-800 face.
             *
             * Page titles are set at 800. Windows 11 has Segoe UI Variable
             * Text, which covers that weight, so a title renders properly
             * heavy. Windows 10 does not have it and falls through to static
             * Segoe UI, whose heaviest face is Bold (700) - the same heading
             * came out visibly thinner, on the same build and browser.
             *
             * Windows 10 does ship Segoe UI Black as its own family, so the
             * weight exists on the machine; nothing in the stack was reaching
             * it. This maps it in under a name of its own, used only for
             * 800-900.
             *
             * `local()` only - no font is downloaded or redistributed, which
             * matters because the Segoe faces are Microsoft's and cannot be
             * served as web fonts. On a machine without them this rule matches
             * nothing and the stack behaves exactly as before.
             */
            "@font-face": {
              fontFamily: "Segoe UI Heavy",
              src: 'local("Segoe UI Black")',
              fontWeight: "800 900",
              fontStyle: "normal",
            },
          }}
        />
        <BrowserRouter>
          <ToastProvider>
            <ConfirmProvider>
              <RoutedApp />
            </ConfirmProvider>
          </ToastProvider>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>
);
