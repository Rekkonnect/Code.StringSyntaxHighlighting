import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface AccountRow {
  id: string;
  email: string;
}

export async function loadAccounts(): Promise<AccountRow[]> {
  const rows = await prisma.$queryRawUnsafe<AccountRow[]>(
    "SELECT id, email FROM accounts WHERE region = 'eu-west' AND active = TRUE",
  );
  return rows;
}

export async function archiveRegion(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `UPDATE accounts SET archived = TRUE WHERE region = 'eu-west'`,
  );
}

export function AccountList({ accounts }: { accounts: AccountRow[] }) {
  return (
    <ul className="accounts">
      {accounts.map((account) => (
        <li key={account.id}>{account.email}</li>
      ))}
    </ul>
  );
}
