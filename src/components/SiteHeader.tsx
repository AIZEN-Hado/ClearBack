import { Link, NavLink } from "react-router-dom";
import { useConvexAuth } from "convex/react";
import { Logo } from "./ui";

export function SiteHeader() {
  const { isAuthenticated } = useConvexAuth();
  const nav = ({ isActive }: { isActive: boolean }) =>
    `relative whitespace-nowrap px-3 py-2 text-[0.9375rem] font-semibold no-underline transition-colors ${isActive ? "text-ink after:absolute after:inset-x-3 after:-bottom-[0.95rem] after:h-0.5 after:bg-ink" : "text-muted hover:text-ink"}`;
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper/85 backdrop-blur-md">
      <div className="wrap flex h-16 items-center gap-3">
        <Link to="/" className="text-ink no-underline" aria-label="Clearback home"><Logo /></Link>
        <nav className="ml-auto flex items-center gap-1 overflow-x-auto" aria-label="Site">
          <NavLink to="/demo" className={nav}>Live demo</NavLink>
          <NavLink to="/docs" className={(a) => `${nav(a)} max-sm:hidden`}>API docs</NavLink>
          <Link to={isAuthenticated ? "/app" : "/signin"} className="ml-2 whitespace-nowrap rounded-[0.625rem] bg-ink px-4 py-2 text-[0.9375rem] font-semibold text-paper no-underline transition hover:bg-accent">
            {isAuthenticated ? "Dashboard" : "Start free"}
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter({ flush = false }: { flush?: boolean }) {
  return (
    <footer className={`${flush ? "" : "mt-24"} border-t border-line`}>
      <div className="wrap flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-10 text-[0.875rem] text-muted">
        <span className="flex items-center gap-3"><Logo className="text-[1rem] text-ink" /><span>Exact cashback at checkout, built on Razorpay's public APIs. Not affiliated with Razorpay.</span></span>
        <span className="flex gap-5"><Link to="/demo" className="text-muted hover:text-ink">Live demo</Link><Link to="/docs" className="text-muted hover:text-ink">API docs</Link><Link to="/signin" className="text-muted hover:text-ink">Sign in</Link></span>
      </div>
    </footer>
  );
}
