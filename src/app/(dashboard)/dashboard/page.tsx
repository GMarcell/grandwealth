import { DashboardContent } from "@/components/dashboard/dashboard-content"

/**
 * Dashboard page — server component shell.
 *
 * All data-fetching, the page header, and interactive content live in the client
 * DashboardContent component. Auth is handled by the parent layout
 * ((dashboard)/layout.tsx) and middleware.
 */
export default function DashboardPage() {
  return <DashboardContent />
}
