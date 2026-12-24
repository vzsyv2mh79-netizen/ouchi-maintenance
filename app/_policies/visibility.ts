import policy from './ja.json';
import { availability } from './availability.mjs';

// Only the visibility decision crosses into the interactive application.
export const { published, visible } = availability(policy, process.env);
