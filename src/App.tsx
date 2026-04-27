/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo } from 'react';
import { 
  PlusCircle, 
  MinusCircle, 
  TrendingUp, 
  TrendingDown, 
  Wallet, 
  Calendar, 
  Tag, 
  Trash2, 
  Edit2,
  ChevronLeft, 
  ChevronRight,
  PieChart as PieChartIcon,
  List as ListIcon,
  X,
  LogOut,
  LogIn
} from 'lucide-react';
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  Tooltip as RechartsTooltip,
  Legend
} from 'recharts';
import { format, startOfMonth, endOfMonth, isWithinInterval, parseISO, addMonths, subMonths, differenceInDays } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { 
  Transaction, 
  TransactionType, 
  INCOME_CATEGORIES, 
  EXPENSE_CATEGORIES 
} from './types';
import { auth, db } from './lib/firebase';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut,
  User
} from 'firebase/auth';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc,
  setDoc,
  serverTimestamp,
  orderBy
} from 'firebase/firestore';

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function safeParseDate(dateInput: any): Date {
  if (!dateInput) return new Date();
  if (dateInput instanceof Date) return dateInput;
  if (typeof dateInput.toDate === 'function') return dateInput.toDate();
  if (typeof dateInput === 'string') {
    // Check if it's actually an ISO string or just a date string
    try {
      return parseISO(dateInput);
    } catch (e) {
      const parsed = new Date(dateInput);
      return isNaN(parsed.getTime()) ? new Date() : parsed;
    }
  }
  if (typeof dateInput === 'number') return new Date(dateInput);
  
  // Fallback for objects that might have seconds/nanoseconds (Firestore raw)
  if (dateInput.seconds !== undefined) {
    return new Date(dateInput.seconds * 1000);
  }

  return new Date();
}

function getCreatedAtDate(createdAt: any): Date {
  return safeParseDate(createdAt);
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  
  const [currentDate, setCurrentDate] = useState(new Date());
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [formData, setFormData] = useState<Omit<Transaction, 'id' | 'userId' | 'createdAt'>>({
    type: 'expense',
    amount: 0,
    category: EXPENSE_CATEGORIES[0],
    description: '',
    date: format(new Date(), 'yyyy-MM-dd'),
  });

  // Auth Listener
  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setUser(user);
      setLoading(false);
    });
  }, []);

  // Firestore Sync
  useEffect(() => {
    if (!user) {
      setTransactions([]);
      return;
    }

    const q = query(
      collection(db, 'transactions'),
      where('userId', '==', user.uid),
      orderBy('date', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id
      })) as Transaction[];
      setTransactions(data);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'transactions');
    });

    return () => unsubscribe();
  }, [user]);

  const login = async () => {
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (error) {
      console.error("Login failed", error);
    }
  };

  const logout = () => signOut(auth);

  // Current month intervals
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);

  // Filter transactions for current month
  const currentMonthTransactions = useMemo(() => {
    return transactions.filter(t => 
      isWithinInterval(safeParseDate(t.date), { start: monthStart, end: monthEnd })
    ).sort((a, b) => safeParseDate(b.date).getTime() - safeParseDate(a.date).getTime());
  }, [transactions, monthStart, monthEnd]);

  // Stats calculation
  const stats = useMemo(() => {
    const income = currentMonthTransactions
      .filter(t => t.type === 'income')
      .reduce((acc, t) => acc + t.amount, 0);
    const expenses = currentMonthTransactions
      .filter(t => t.type === 'expense')
      .reduce((acc, t) => acc + t.amount, 0);
    return { income, expenses, balance: income - expenses };
  }, [currentMonthTransactions]);

  // Chart data
  const chartData = useMemo(() => {
    const categories: Record<string, number> = {};
    currentMonthTransactions
      .filter(t => t.type === 'expense')
      .forEach(t => {
        categories[t.category] = (categories[t.category] || 0) + t.amount;
      });
    return Object.entries(categories).map(([name, value]) => ({ name, value }));
  }, [currentMonthTransactions]);

  const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#06b6d4'];

  const handleAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || formData.amount <= 0) return;
    
    try {
      if (editingId) {
        const trans = transactions.find(t => t.id === editingId);
        if (!trans) return;

        // Verify 30-day window client-side
        const daysDiff = differenceInDays(new Date(), getCreatedAtDate(trans.createdAt));
        if (daysDiff >= 30) {
          alert('දින 30කට වඩා පැරණි ගනුදෙනු වෙනස් කළ නොහැක.');
          return;
        }

        const transRef = doc(db, 'transactions', editingId);
        await setDoc(transRef, {
          ...formData,
          id: editingId,
          userId: user.uid,
          createdAt: trans.createdAt, // Keep original
          updatedAt: serverTimestamp()
        });
      } else {
        const transRef = doc(collection(db, 'transactions'));
        await setDoc(transRef, {
          ...formData,
          id: transRef.id,
          userId: user.uid,
          createdAt: serverTimestamp()
        });
      }
      
      setIsAddModalOpen(false);
      setEditingId(null);
      setFormData({
        type: 'expense',
        amount: 0,
        category: EXPENSE_CATEGORIES[0],
        description: '',
        date: format(new Date(), 'yyyy-MM-dd'),
      });
    } catch (error) {
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'transactions');
    }
  };

  const deleteTransaction = async (id: string, createdAt: any) => {
    if (!user) return;
    
    const transDate = getCreatedAtDate(createdAt);
    const daysDiff = differenceInDays(new Date(), transDate);
    
    if (daysDiff >= 30) {
      console.warn('Cannot delete transactions older than 30 days');
      return;
    }

    try {
      await deleteDoc(doc(db, 'transactions', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `transactions/${id}`);
    }
  };

  const startEdit = (t: Transaction) => {
    const daysDiff = differenceInDays(new Date(), getCreatedAtDate(t.createdAt));
    if (daysDiff >= 30) {
      console.warn('Cannot edit transactions older than 30 days');
      return;
    }
    setEditingId(t.id);
    setFormData({
      type: t.type,
      amount: t.amount,
      category: t.category,
      description: t.description,
      date: t.date
    });
    setIsAddModalOpen(true);
  };

  const nextMonth = () => setCurrentDate(addMonths(currentDate, 1));
  const prevMonth = () => setCurrentDate(subMonths(currentDate, 1));

  // Translate Months to Sinhala
  const sinhalaMonths: Record<string, string> = {
    'January': 'ජනවාරි', 'February': 'පෙබරවාරි', 'March': 'මාර්තු', 'April': 'අප්රේල්',
    'May': 'මැයි', 'June': 'ජූනි', 'July': 'ජූලි', 'August': 'අගෝස්තු',
    'September': 'සැප්තැම්බර්', 'October': 'ඔක්තෝබර්', 'November': 'නොවැම්බර්', 'December': 'දෙසැම්බර්'
  };
  const currentMonthName = format(currentDate, 'MMMM');
  const displayMonth = `${sinhalaMonths[currentMonthName] || currentMonthName} ${format(currentDate, 'yyyy')}`;

  const [reportStartDate, setReportStartDate] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [reportEndDate, setReportEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));

  // Custom Report Data
  const reportData = useMemo(() => {
    const start = parseISO(reportStartDate);
    const end = endOfMonth(parseISO(reportEndDate)); // inclusive of the end day
    
    const filtered = transactions.filter(t => 
      t.type === 'expense' && 
      isWithinInterval(safeParseDate(t.date), { start, end })
    );

    const categories: Record<string, number> = {};
    filtered.forEach(t => {
      categories[t.category] = (categories[t.category] || 0) + t.amount;
    });

    return Object.entries(categories)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [transactions, reportStartDate, reportEndDate]);

  const reportTotal = reportData.reduce((acc, curr) => acc + curr.value, 0);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8fafc]">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-indigo-600 border-t-transparent"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white p-8 md:p-12 rounded-[40px] shadow-2xl shadow-indigo-100 max-w-md w-full text-center space-y-8"
        >
          <div className="w-24 h-24 bg-indigo-50 rounded-full flex items-center justify-center mx-auto">
            <Wallet className="w-12 h-12 text-indigo-600" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-slate-900 mb-2">වියදම් පියස</h1>
            <p className="text-slate-500">ඔබේ මූල්ය තොරතුරු පහසුවෙන් කළමනාකරණය කිරීමට ලොග් වන්න</p>
          </div>
          <button 
            onClick={login}
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-4 rounded-2xl font-bold shadow-lg shadow-indigo-100 transition-all flex items-center justify-center gap-2 transform hover:-translate-y-1"
          >
            <LogIn className="w-5 h-5" />
            Google හරහා සම්බන්ධ වන්න
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 font-sans p-3 md:p-8 pb-24 md:pb-8">
      <div className="max-w-4xl mx-auto space-y-6 md:space-y-8">
        
        {/* Header */}
        <header className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {user.photoURL && <img src={user.photoURL} className="w-10 h-10 rounded-full border-2 border-indigo-100" referrerPolicy="no-referrer" />}
              <div>
                <h1 className="text-xl md:text-2xl font-bold tracking-tight text-indigo-900">හලෝ, {user.displayName ? user.displayName.split(' ')[0] : 'මිතුරා'}!</h1>
                <p className="text-slate-500 text-xs md:text-sm">අද ඔබේ වියදම් සටහන් කරන්න</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={logout} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400 transition-colors">
                <LogOut className="w-5 h-5" />
              </button>
              <div className="hidden md:block">
                <button 
                  onClick={() => {
                    setEditingId(null);
                    setFormData({
                      type: 'expense',
                      amount: 0,
                      category: EXPENSE_CATEGORIES[0],
                      description: '',
                      date: format(new Date(), 'yyyy-MM-dd'),
                    });
                    setIsAddModalOpen(true);
                  }}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-2xl font-semibold shadow-lg shadow-indigo-100 transition-all flex items-center gap-2"
                >
                  <PlusCircle className="w-5 h-5" />
                  ඇතුළත් කරන්න
                </button>
              </div>
            </div>
          </div>
          
          <div className="flex items-center justify-between bg-white rounded-2xl p-2 shadow-sm border border-slate-200">
            <button 
              onClick={prevMonth}
              className="p-2 hover:bg-slate-50 rounded-xl transition-colors"
            >
              <ChevronLeft className="w-5 h-5 text-slate-600" />
            </button>
            <div className="px-4 font-bold text-slate-700 text-base md:text-lg">
              {displayMonth}
            </div>
            <button 
              onClick={nextMonth}
              className="p-2 hover:bg-slate-50 rounded-xl transition-colors"
            >
              <ChevronRight className="w-5 h-5 text-slate-600" />
            </button>
          </div>
        </header>

        {/* Stats Cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white p-5 rounded-3xl shadow-sm border border-slate-100 flex items-center gap-4"
          >
            <div className="p-3 bg-emerald-50 rounded-2xl">
              <TrendingUp className="w-6 h-6 md:w-8 md:h-8 text-emerald-600" />
            </div>
            <div>
              <p className="text-[10px] md:text-xs font-bold text-slate-400 uppercase tracking-wider">මුළු ආදායම</p>
              <p className="text-xl md:text-2xl font-bold text-emerald-700">රු. {stats.income.toLocaleString()}</p>
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-white p-5 rounded-3xl shadow-sm border border-slate-100 flex items-center gap-4"
          >
            <div className="p-3 bg-rose-50 rounded-2xl">
              <TrendingDown className="w-6 h-6 md:w-8 md:h-8 text-rose-600" />
            </div>
            <div>
              <p className="text-[10px] md:text-xs font-bold text-slate-400 uppercase tracking-wider">මුළු වියදම</p>
              <p className="text-xl md:text-2xl font-bold text-rose-700">රු. {stats.expenses.toLocaleString()}</p>
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="bg-indigo-600 p-5 rounded-3xl shadow-lg shadow-indigo-100 flex items-center gap-4 text-white"
          >
            <div className="p-3 bg-white/20 rounded-2xl">
              <Wallet className="w-6 h-6 md:w-8 md:h-8 text-white" />
            </div>
            <div>
              <p className="text-[10px] md:text-xs font-bold text-indigo-100 uppercase tracking-wider">ඉතිරිය</p>
              <p className="text-xl md:text-2xl font-bold">රු. {stats.balance.toLocaleString()}</p>
            </div>
          </motion.div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 md:gap-8">
          
          {/* Chart Section */}
          <section className="lg:col-span-2">
            <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 h-full flex flex-col min-h-[350px]">
              <div className="flex items-center gap-2 mb-6">
                <PieChartIcon className="w-5 h-5 text-indigo-600" />
                <h2 className="text-lg font-bold">වියදම් විශ්ලේෂණය</h2>
              </div>
              
              {chartData.length > 0 ? (
                <div className="flex-grow flex items-center justify-center">
                  <ResponsiveContainer width="100%" height={250}>
                    <PieChart>
                      <Pie
                        data={chartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={70}
                        paddingAngle={5}
                        dataKey="value"
                      >
                        {chartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <RechartsTooltip />
                      <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '12px' }}/>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex-grow flex flex-col items-center justify-center text-slate-400 space-y-2 py-10">
                  <PieChartIcon className="w-10 h-10 opacity-20" />
                  <p className="text-sm">මෙම මාසය සඳහා දත්ත නොමැත</p>
                </div>
              )}
            </div>
          </section>

          {/* Transactions List */}
          <section className="lg:col-span-3">
            <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 min-h-[400px]">
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-2">
                  <ListIcon className="w-5 h-5 text-indigo-600" />
                  <h2 className="text-lg font-bold">ගනුදෙනු ලේඛනය</h2>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 bg-slate-50 px-2 py-1 rounded-lg">
                  {currentMonthTransactions.length} ක් ඇත
                </span>
              </div>

              <div className="space-y-3">
                {currentMonthTransactions.length > 0 ? (
                  currentMonthTransactions.map((t) => (
                    <motion.div 
                      layout
                      initial={{ opacity: 0, x: -5 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      key={t.id}
                      className="group flex items-center justify-between p-3 md:p-4 rounded-2xl bg-slate-50 hover:bg-white hover:shadow-md transition-all border border-slate-50 hover:border-slate-200"
                    >
                      <div className="flex items-center gap-3 md:gap-4 overflow-hidden">
                        <div className={cn(
                          "p-2 md:p-2.5 rounded-xl shrink-0",
                          t.type === 'income' ? "bg-emerald-100 text-emerald-600" : "bg-rose-100 text-rose-600"
                        )}>
                          {t.type === 'income' ? <TrendingUp className="w-4 h-4 md:w-5 md:h-5" /> : <TrendingDown className="w-4 h-4 md:w-5 md:h-5" />}
                        </div>
                        <div className="truncate">
                          <p className="font-bold text-slate-800 text-sm md:text-base truncate">{t.description || t.category}</p>
                          <div className="flex items-center gap-2 text-[10px] md:text-xs text-slate-500">
                            <span className="bg-white px-1.5 py-0.5 rounded border border-slate-200">{t.category}</span>
                            <span className="text-slate-300">•</span>
                            <span>{format(safeParseDate(t.date), 'MMM d')}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 md:gap-2 shrink-0">
                        <p className={cn(
                          "font-bold text-base md:text-lg mr-2",
                          t.type === 'income' ? "text-emerald-600" : "text-rose-600"
                        )}>
                          {t.type === 'income' ? '+' : '-'} {t.amount.toLocaleString()}
                        </p>
                        
                        {differenceInDays(new Date(), safeParseDate(t.createdAt)) < 30 && (
                          <div className="flex items-center gap-1">
                            <button 
                              onClick={() => startEdit(t)}
                              className="p-1.5 md:p-2 hover:bg-indigo-50 text-slate-300 hover:text-indigo-600 rounded-xl transition-all"
                            >
                              <Edit2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
                            </button>
                            <button 
                              onClick={() => deleteTransaction(t.id, t.createdAt)}
                              className="p-1.5 md:p-2 hover:bg-rose-50 text-slate-300 hover:text-rose-600 rounded-xl transition-all"
                            >
                              <Trash2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  ))
                ) : (
                  <div className="flex flex-col items-center justify-center py-20 text-slate-400 space-y-4">
                    <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center">
                      <ListIcon className="w-8 h-8 opacity-20" />
                    </div>
                    <p className="text-sm font-medium text-center">තවමත් ගනුදෙනු ඇතුළත් කර නැත.</p>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Custom Period Report Section */}
        <section className="space-y-4">
          <div className="bg-white p-6 rounded-[32px] shadow-sm border border-slate-100">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-indigo-600" />
                <h2 className="text-lg font-bold">කාලසීමාව අනුව වාර්තාව</h2>
              </div>
              
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">සිට</span>
                  <input 
                    type="date" 
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                    className="bg-transparent text-sm font-bold outline-none border-none p-0"
                  />
                </div>
                <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">දක්වා</span>
                  <input 
                    type="date" 
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                    className="bg-transparent text-sm font-bold outline-none border-none p-0"
                  />
                </div>
              </div>
            </div>

            {reportData.length > 0 ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Summary List */}
                  <div className="space-y-3">
                    {reportData.map((item, idx) => (
                      <div key={item.name} className="flex flex-col gap-1">
                        <div className="flex justify-between text-sm">
                          <span className="font-bold text-slate-700">{item.name}</span>
                          <span className="font-bold text-indigo-600">රු. {item.value.toLocaleString()}</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${(item.value / reportTotal) * 100}%` }}
                            className="bg-indigo-500 h-full rounded-full"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Total Card */}
                  <div className="bg-indigo-50 rounded-3xl p-6 flex flex-col items-center justify-center text-center space-y-2 border border-indigo-100">
                    <p className="text-indigo-400 font-bold uppercase tracking-widest text-[10px]">තෝරාගත් කාලයේ මුළු වියදම</p>
                    <p className="text-3xl font-black text-indigo-900 font-mono">රු. {reportTotal.toLocaleString()}</p>
                    <p className="text-xs text-indigo-400">
                      {format(parseISO(reportStartDate), 'yyyy/MM/dd')} සිට {format(parseISO(reportEndDate), 'yyyy/MM/dd')} දක්වා
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-12 flex flex-col items-center justify-center text-slate-400 space-y-2">
                <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center">
                  <Calendar className="w-8 h-8 opacity-20" />
                </div>
                <p className="text-sm">මෙම කාලසීමාව සඳහා දත්ත නොමැත</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Mobile Sticky Add Button */}
      <div className="md:hidden fixed bottom-6 left-1/2 -translate-x-1/2 px-4 w-full max-w-xs z-40">
        <button 
          onClick={() => {
            setEditingId(null);
            setFormData({
              type: 'expense',
              amount: 0,
              category: EXPENSE_CATEGORIES[0],
              description: '',
              date: format(new Date(), 'yyyy-MM-dd'),
            });
            setIsAddModalOpen(true);
          }}
          className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-4 rounded-2xl font-bold shadow-2xl shadow-indigo-200 transition-all flex items-center justify-center gap-2 active:scale-95"
        >
          <PlusCircle className="w-6 h-6" />
          නව ගනුදෙනුවක්
        </button>
      </div>

      {/* Add Transaction Modal */}
      <AnimatePresence>
        {isAddModalOpen && (
          <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setIsAddModalOpen(false);
                setEditingId(null);
              }}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="relative bg-white w-full max-w-md rounded-t-[32px] md:rounded-[32px] shadow-2xl p-6 md:p-8 overflow-hidden max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">{editingId ? 'ගනුදෙනුව සංස්කරණය' : 'නව ගනුදෙනුවක්'}</h2>
                <button 
                  onClick={() => {
                    setIsAddModalOpen(false);
                    setEditingId(null);
                  }}
                  className="p-2 hover:bg-slate-100 rounded-full transition-colors"
                >
                  <X className="w-6 h-6 text-slate-400" />
                </button>
              </div>

              <form onSubmit={handleAddTransaction} className="space-y-5">
                {/* Type Toggle */}
                <div className="flex p-1 bg-slate-100 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setFormData({ 
                        ...formData, 
                        type: 'expense', 
                        category: EXPENSE_CATEGORIES[0] 
                      });
                    }}
                    className={cn(
                      "flex-1 py-3 rounded-xl font-bold text-sm transition-all",
                      formData.type === 'expense' 
                        ? "bg-white text-rose-600 shadow-sm" 
                        : "text-slate-500 hover:text-slate-700"
                    )}
                  >
                    වියදම
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormData({ 
                        ...formData, 
                        type: 'income', 
                        category: INCOME_CATEGORIES[0] 
                      });
                    }}
                    className={cn(
                      "flex-1 py-3 rounded-xl font-bold text-sm transition-all",
                      formData.type === 'income' 
                        ? "bg-white text-emerald-600 shadow-sm" 
                        : "text-slate-500 hover:text-slate-700"
                    )}
                  >
                    ආදායම
                  </button>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] md:text-xs font-bold uppercase tracking-widest text-slate-400 ml-1">මුදල (රුපියල්)</label>
                    <input 
                      type="number" 
                      inputMode="decimal"
                      required
                      value={formData.amount || ''}
                      onChange={(e) => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })}
                      placeholder="0.00"
                      className="w-full bg-slate-50 border border-slate-100 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100 rounded-2xl p-4 text-xl md:text-2xl font-bold transition-all outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] md:text-xs font-bold uppercase tracking-widest text-slate-400 ml-1">ප්‍රවර්ගය</label>
                    <select 
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-100 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100 rounded-2xl p-4 font-bold text-sm md:text-base transition-all appearance-none outline-none"
                    >
                      {(formData.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] md:text-xs font-bold uppercase tracking-widest text-slate-400 ml-1">විස්තරය</label>
                    <input 
                      type="text" 
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      placeholder="කුමක් සඳහාද?"
                      className="w-full bg-slate-50 border border-slate-100 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100 rounded-2xl p-4 font-bold text-sm md:text-base transition-all outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] md:text-xs font-bold uppercase tracking-widest text-slate-400 ml-1">දිනය</label>
                    <input 
                      type="date" 
                      required
                      value={formData.date}
                      onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-100 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100 rounded-2xl p-4 font-bold text-sm md:text-base transition-all outline-none"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button 
                    type="submit"
                    className={cn(
                      "w-full py-4 md:py-5 rounded-2xl font-bold text-white shadow-xl transition-all transform active:scale-95",
                      formData.type === 'income' ? "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-100" : "bg-rose-600 hover:bg-rose-700 shadow-rose-100"
                    )}
                  >
                    දත්ත ඇතුළත් කරන්න
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

