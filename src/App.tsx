import { Component, useMemo, useState, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import { RPC_URL } from "./lib/solana";
import { BottomNav, Sidebar, TopNav } from "./components/Chrome";
import { ExplorePage } from "./pages/Explore";
import { TokenDetailPage } from "./pages/TokenDetail";
import { CreatePage } from "./pages/Create";
import { ActivityPage, WatchlistPage } from "./pages/Activity";
import { PortfolioPage } from "./pages/Portfolio";
import { HowItWorks } from "./components/HowItWorks";
import { HelpSupport } from "./components/HelpSupport";

export type Route =
  | { page: "explore" }
  | { page: "token"; mint: string }
  | { page: "create" }
  | { page: "how" }
  | { page: "help" }
  | { page: "watchlist" }
  | { page: "activity" }
  | { page: "portfolio" };

/** A render throw (e.g. an absurd amount breaking quote math) must show a
 *  fallback with a reload button, never a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(err: unknown) {
    return { hasError: true, message: err instanceof Error ? err.message : String(err) };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="card" role="alert" style={{ maxWidth: 640, margin: "40px auto" }}>
          <h3>Something went wrong</h3>
          <p>The page hit an unexpected error. Your wallet and tokens are unaffected — this is a display error only.</p>
          <p className="small muted">{this.state.message}</p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload page</button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [route, setRoute] = useState<Route>({ page: "explore" });
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);

  const navigate = (r: Route) => {
    setRoute(r);
    window.scrollTo({ top: 0 });
  };

  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <div className="app-shell">
            <TopNav route={route} navigate={navigate} />
            <div className="main-layout">
              <Sidebar route={route} navigate={navigate} />
              <main className="content wide">
                {route.page === "explore" && <ExplorePage navigate={navigate} />}
                {route.page === "token" && <TokenDetailPage mintStr={route.mint} navigate={navigate} />}
                {route.page === "create" && <CreatePage navigate={navigate} />}
                {route.page === "how" && <HowItWorks />}
                {route.page === "help" && <HelpSupport />}
                {route.page === "watchlist" && <WatchlistPage navigate={navigate} />}
                {route.page === "activity" && <ActivityPage navigate={navigate} />}
                {route.page === "portfolio" && <PortfolioPage navigate={navigate} />}
                <p className="footer-note">
                  CurveNest · Solana Devnet only · Test SOL, test tokens — no real value. Program:{" "}
                  <a href="https://explorer.solana.com/address/DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL?cluster=devnet" target="_blank" rel="noreferrer" title="DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL">DFWC…ye2FqL</a>
                </p>
              </main>
            </div>
            <BottomNav route={route} navigate={navigate} />
          </div>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
