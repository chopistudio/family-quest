# FamilyQuest

FamilyQuest is a family chore and reward app with two connected portals:

- **Parent Hub** for managing kids, chores, photo approvals, star balances, and the reward store.
- **Kid Zone** for completing chores, tracking Gatekeeper progress, earning stars, and redeeming rewards.

Built with plain HTML, CSS, JavaScript, Tailwind CSS CDN, and Supabase.



### Parent Hub

- Create and manage child profiles.
- Assign **Must-Do Gatekeeper** chores and **Bonus** star chores.
- Choose click, photo, or approval-based verification.
- Review submitted photo proof and notes.
- Approve or reject completed chores.
- Create, edit, and remove reward-store items.
- Fulfill or refund reward claims.
- Switch between multiple kids in the family.

### Kid Zone

- Sign in with a kid username and secret password.
- Complete mandatory chores to unlock the Reward Store.
- Track a kid-specific star wallet.
- Earn stars from verified Bonus chores.
- Submit photo proof or mark verification-ready chores complete.
- Redeem rewards when Gatekeeper chores are complete and enough stars are available.
- Watch pending reward claims and their fulfillment status.

### Shared

- Real-time Supabase updates across parent and kid sessions.
- Automatic daily chore reset behavior based on the parent timezone.
- Confetti and toast feedback for reward redemptions and unlocks.
- Responsive, kid-friendly interface with persistent selected-kid state.

