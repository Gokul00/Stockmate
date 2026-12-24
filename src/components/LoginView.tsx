import { useState } from 'react';
import { Snowflake, ArrowRight, ShieldCheck, BarChart3, PackageCheck } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase.ts';

interface LoginViewProps {
  onSignedIn: () => void;
}

export function LoginView({ onSignedIn }: LoginViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const handleLogin = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FA] grid lg:grid-cols-2 items-stretch">
      <div className="flex flex-col justify-between p-8 sm:p-12 lg:p-16">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#0E7490] text-white flex items-center justify-center">
            <Snowflake className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-lg tracking-tight text-slate-900">
            Stockmate
          </span>
        </div>

        <div className="max-w-md my-12">
          <p className="text-xs font-medium text-[#0E7490] mb-3">
            Ice cream retail operations
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
            Keep every freezer batch, bill, and margin in sync.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-600 leading-relaxed">
            Track pack-to-piece stock, FEFO batch expiries, purchase orders with free schemes and meltage deductions, fast POS billing, cash drawer shifts, and daily or monthly GST and profit reports.
          </p>

          <div className="mt-8 space-y-3 border-t border-slate-200 pt-6">
            <div className="flex items-start gap-3 text-sm text-slate-700">
              <PackageCheck className="w-4 h-4 text-[#0E7490] mt-0.5 shrink-0" />
              <span>Box-to-piece conversions, freezer zones, and expired batch billing protection</span>
            </div>
            <div className="flex items-start gap-3 text-sm text-slate-700">
              <ShieldCheck className="w-4 h-4 text-[#0E7490] mt-0.5 shrink-0" />
              <span>Exact batch COGS, return-to-batch restore, and supplier payable aging</span>
            </div>
            <div className="flex items-start gap-3 text-sm text-slate-700">
              <BarChart3 className="w-4 h-4 text-[#0E7490] mt-0.5 shrink-0" />
              <span>Daily & monthly reports: expiry aging, reorder velocity, margins, and GST summary</span>
            </div>
          </div>

          <div className="mt-8">
            <button
              onClick={handleLogin}
              disabled={loading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-lg bg-[#0E7490] text-white text-sm font-medium hover:bg-[#0B5E75] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {loading ? 'Signing in...' : 'Continue with Google'}
              <ArrowRight className="w-4 h-4" />
            </button>
            {error && (
              <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {error}
              </p>
            )}
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Your store inventory, invoices, and reports persist securely in PostgreSQL.
        </p>
      </div>

      <div className="relative hidden lg:block bg-slate-200 overflow-hidden">
        {!imgFailed ? (
          <img
            src="/src/assets/images/stockmate_login_hero_1798100232431.jpg"
            alt="Modern ice cream retail display freezer counter"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-slate-100 via-cyan-50 to-slate-200 flex items-center justify-center">
            <Snowflake className="w-20 h-20 text-cyan-700/30" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent flex items-end p-12">
          <div className="text-white max-w-md">
            <p className="text-xs text-cyan-200 mb-2">End-to-end retail workflow</p>
            <p className="font-display text-xl font-semibold leading-snug">
              Purchase Order → Goods Receipt → Deep Freezer Batches → Counter POS → Daily & Monthly Reports
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
