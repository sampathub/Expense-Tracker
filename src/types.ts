/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type TransactionType = 'income' | 'expense';

export type Category = 
  | 'Salary' | 'Freelance' | 'Gift' | 'Investment' | 'Other' // Income
  | 'Food' | 'Transport' | 'Rent' | 'Shopping' | 'Entertainment' | 'Utilities' | 'Health' // Expense
  | 'Other';

export interface Transaction {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  date: string; // ISO string
  createdAt: any; // Firestore Timestamp
}

export const INCOME_CATEGORIES = ['වැටුප්', 'අතිරේක ආදායම්', 'තෑගි', 'ආයෝජන', 'වෙනත්'];
export const EXPENSE_CATEGORIES = ['ආහාර', 'ගමන් වියදම්', 'කුලී', 'සාප්පු සවාරි', 'විනෝදාස්වාදය', 'බිල්පත්', 'සෞඛ්‍යය', 'අධ්‍යාපනය', 'වෙනත්'];
