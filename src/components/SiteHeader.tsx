import { Link, NavLink } from "react-router-dom";
import { useConvexAuth } from "convex/react";
import { Logo } from "./ui";

export function SiteHeader() {
  const { isAuthenticated } = useConvexAuth();
  const nav = ({ isActive }: { isActive: boolean }) => `rounded-[9px] px-3 py-2 text-[14px] font-semibold no-underline ${isActive ? "text-ink" : "text-muted hover:text-ink"}`;
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-[60px] max-w-[1120px] items-center gap-3 px-[18px]">
        <Link to="/" className="text-ink no-underline" aria-label="Clearback home"><Logo /></Link>
        <nav className="ml-auto flex items-center gap-1 overflow-x-auto" aria-label="Site">
          <NavLink to="/demo" className={nav}>Live demo</NavLink>
          <NavLink to="/docs" className={nav}>Docs</NavLink>
          <Link to={isAuthenticated ? "/app" : "/signin"} className="ml-1 whitespace-nowrap rounded-[10px] bg-ink px-3.5 py-2 text-[14px] font-semibold text-paper no-underline">
            {isAuthenticated ? "Dashboard" : "Start free"}
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-3 px-[18px] py-8 text-[13px] text-muted">
        <span>Clearback is an independent product built on Razorpay's public APIs. Not affiliated with Razorpay.</span>
        <span className="flex gap-4"><Link to="/docs" className="text-muted">API docs</Link><Link to="/demo" className="text-muted">Demo</Link></span>
      </div>
    </footer>
  );
}
