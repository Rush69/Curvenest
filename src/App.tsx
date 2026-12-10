import { useMemo, useState } from "react";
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

export type Route =
  | { page: "explore" }
  | { page: "token"; mint: string }
  | { page: "create" }
  | { page: "how" }
  | { page: "watchlist" }
  | { page: "activity" }
  | { page: "portfolio" };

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
