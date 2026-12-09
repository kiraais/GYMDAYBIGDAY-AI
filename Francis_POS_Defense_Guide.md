# Supercool Ice Depot POS Defense Guide for Francis

Francis demonstrates how Supercool Ice Depot POS registers a business customer and its delivery location, then how an administrator creates a staff login and verifies its permissions.

## Customer management

**Business customers** stores account details such as the business name, contact person, phone, billing address, and preferred payment method. **Customer branches** stores each branch name and delivery address. One business can have multiple branches. In SQL Server, `CustomerBranches.CustomerId` links each branch to its parent record in `BusinessCustomers`.

1. Sign in as `francis` and open **Business customers**.
2. Choose **Add business customer**. Use the fictional name **Demo Harbor Café**, contact **Alex Reyes**, and billing address **10 Sample Street, Cebu City**. Keep the account active and choose **Cash** as the preferred payment method.
3. Open **Customer branches** and choose **Add branch**. Select **Demo Harbor Café**, enter **Harbor Branch**, and use **25 Demo Avenue, Cebu City** as the delivery address.
4. Show the saved record in each list. Explain that the billing address belongs to the business account, while the branch address tells the delivery team where to bring the order.

## Setting up users

The **Users** screen lets an administrator create a login, choose its role, change its active status, and reset its password. The role determines what the signed-in user can do. The application stores passwords as salted PBKDF2-HMAC-SHA256 hashes.

1. While signed in as `francis`, open **Administration → Users → Add user**.
2. Enter `francis.cashier`, choose **Cashier**, set **Active?** to **Yes**, and enter a private demo password. Save and show the new row and its assigned role.
3. Sign out and sign in as `francis.cashier`. Open **Business customers** to demonstrate read access. Point out that the add and edit controls are unavailable and that **Administration → Users** is unavailable.
4. If asked to demonstrate offboarding, return to the administrator account, select the demo user, and choose **Edit role and status**. Set **Active?** to **No**, then attempt a fresh sign-in with the demo account to show that inactive users cannot log in.

## Talking points for the panel

**Why separate business accounts and branches?** One company can receive orders at multiple locations. The branch record identifies the correct delivery address without duplicating the account’s billing details.

**Why use two accounts in the demonstration?** The administrator creates the staff account. Signing in as the new cashier shows that the credentials work and that the assigned role limits what the staff member can do.

**Can a cashier create a business customer?** The Cashier role can view business customers and branches. Creating or editing business customer records requires the `CREDIT` permission, which Administrator and Manager have. Managing staff logins requires `ADMIN`, which Administrator has.

**What if a staff member forgets their password?** The administrator can reset it from **Users**. Password storage uses a salted hash, so the administrator sets a new password.

## Rehearsal checklist

- [ ] Practice on the presentation computer and confirm both screens open under `francis`.
- [ ] Use a fresh fictional business name and a fresh cashier username if your rehearsal records are already saved.
- [ ] Keep both passwords out of slides, screenshots, and handouts.
- [ ] Hand off to the cashier and delivery presenter after explaining how the saved branch supplies the delivery address.
