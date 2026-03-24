import { Navigation } from "@/components/Navigation";
import { DashboardProvider } from "@/lib/contexts/DashboardContext";
import styles from "./layout.module.css";

export const metadata = {
  title: "Yellowcard Payout Processing",
  description: "Payout processing system with observability and testing",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <DashboardProvider>
          <div className={styles.appLayout}>
            <Navigation />
            <main className={styles.mainContent}>{children}</main>
          </div>
        </DashboardProvider>
      </body>
    </html>
  );
}
