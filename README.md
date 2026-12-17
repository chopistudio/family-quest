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
- Unlock each reward by verifying its required Must-Do quests.
- Track a kid-specific star wallet.
- Earn stars from verified Bonus chores.
- Submit photo proof or mark verification-ready chores complete.
- Redeem unlocked rewards when enough stars are available.
- Confirm each redemption before spending stars, then open a phone-friendly voucher showing its local date and time.
- Reopen pending tickets from My Vouchers or save a PNG to show a parent. Parents can match the voucher code in Parent Hub before fulfilling it. Saved images do not reflect later fulfillment or refunds.

### Shared

- Real-time Supabase updates across parent and kid sessions.
- Automatic daily chore reset behavior based on the parent timezone.
- Confetti and toast feedback for reward redemptions and unlocks.
- Responsive, kid-friendly interface with persistent selected-kid state.

### Reward categories

Parents can select multiple Gatekeeper categories when creating or editing a reward. Each child needs at least one assigned Must-Do in each selected category. All matching Must-Dos must be verified. For example, selecting Morning and After School lets kids redeem a reward before finishing bedtime chores. Pending approvals keep the reward locked. Bonus quests only affect the star balance.

The default **All categories** covers every assigned Must-Do and allows redemption if none are assigned. Selecting individual categories replaces this default. Clearing the last selection restores it.

Before deploying the frontend, apply pending migrations in `supabase/migrations` in filename order. The first checks the existing wallet signature and stops on a mismatch. The second converts existing single-category rewards into one-element lists and preserves the All categories default.

