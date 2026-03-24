"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./Navigation.module.css";

export function Navigation() {
  const pathname = usePathname();

  const links = [
    { href: "/", label: "Dashboard" },
    { href: "/request-builder", label: "Create Payout" },
    { href: "/observability", label: "Observability" },
    { href: "/tests", label: "API Tests" },
    { href: "/search", label: "Reconciliation" },
    { href: "/payouts", label: "Payouts" },
  ];

  return (
    <nav className={styles.nav}>
      <div className={styles.navContent}>
        <div className={styles.logo}>
          <span className={styles.logoMark}>
            <img src="/logo.png" alt="Yellowcard logo" className={styles.logoImage} />
          </span>
          <span className={styles.title}>Yellowcard Payouts</span>
        </div>
        <ul className={styles.navList}>
          {links.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className={`${styles.navLink} ${pathname === link.href ? styles.active : ""}`}
              >
                <span>{link.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
