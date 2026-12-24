import { Policy, policyMetadata } from '../_policies/policy';

export const metadata = policyMetadata('terms');

export default function Page() {
  return <Policy kind="terms" />;
}
