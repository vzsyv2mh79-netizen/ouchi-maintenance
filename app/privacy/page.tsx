import { Policy, policyMetadata } from '../_policies/policy';

export const metadata = policyMetadata('privacy');

export default function Page() {
  return <Policy kind="privacy" />;
}
