import { visible } from "./_policies/visibility";
import { MaintenanceApp } from "@/components/maintenance-app";

export default function Page() {
  return <MaintenanceApp showPolicies={visible} />;
}
