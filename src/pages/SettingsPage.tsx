import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  Save, Store, Phone, Mail, MapPin, MessageCircle, Star,
  ToggleLeft, ToggleRight, Loader2, Camera, Clock,
  IndianRupee, Timer, ShoppingCart, Table2, AlertTriangle, Truck,
  CheckCircle2, AlertCircle, RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useRestaurant } from '../context/RestaurantContext';
import API from '../lib/api';
import MetaWhatsAppSection from '../components/settings/MetaWhatsAppSection';
import { buildCustomerUrl, WAITER_APP_URL } from '../lib/customerUrl';

// ── Fields included in autosave (Group A) ────────────────────────
// totalTables is intentionally excluded — it has 409 conflict detection
// that requires explicit user acknowledgment.
const AUTOSAVE_FIELDS = [
  'restaurantName','restaurantDescription','restaurantLogo',
  'whatsappNumber','contactNumber','email','address',
  'deliveryCharge','minimumOrderAmount','averagePreparationTime',
  'openingTime','closingTime','autoHoursEnabled',
  'currency','countryCode','upiId','deliveryPaymentMode',
  'deliveryRadiusKm','deliveryLatitude','deliveryLongitude',
  'gstEnabled','sgstRate','cgstRate',
] as const;

type AutosaveField = typeof AUTOSAVE_FIELDS[number];

// ── Debounce timings by field type ──────────────────────────────
function debounceFor(key: string): number {
  if (key === 'currency' || key === 'countryCode' || key === 'deliveryPaymentMode') return 500;
  if (key === 'autoHoursEnabled' || key === 'gstEnabled') return 300;
  return 1500;
}

// ── Reliable equality for all supported field types ─────────────
function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b;
  return String(a) === String(b);
}

// ── Build partial payload: only fields that differ from saved snapshot ──
function buildDiff(
  current: Record<string, unknown>,
  saved: Record<string, unknown>
): Record<string, unknown> {
  const diff: Record<string, unknown> = {};
  for (const key of AUTOSAVE_FIELDS) {
    if (!valuesEqual(current[key], saved[key])) {
      // Preserve explicit null for lat/lng when cleared
      diff[key] = current[key] ?? null;
    }
  }
  return diff;
}

type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export function SettingsPage() {
  const { restaurant, isLoading, updateSettingsPartial, toggleOpen, toggleFeedback, toggleWhatsapp, toggleOnlineDelivery, refreshRestaurant } = useRestaurant();

  const [formData, setFormData] = useState<any>({
    restaurantName: '',
    restaurantDescription: '',
    restaurantLogo: '',
    whatsappNumber: '',
    contactNumber: '',
    email: '',
    address: '',
    deliveryCharge: 0,
    minimumOrderAmount: 0,
    averagePreparationTime: 20,
    openingTime: '09:00',
    closingTime: '23:00',
    autoHoursEnabled: false,
    currency: 'INR',
    countryCode: 'IN',
    upiId: '',
    totalTables: 10,
    deliveryPaymentMode: 'COD',
    deliveryRadiusKm: 0,
    deliveryLatitude: null,
    deliveryLongitude: null,
    gstEnabled: false,
    sgstRate: 0,
    cgstRate: 0,
  });

  const [tableError,       setTableError]        = useState('');
  const [tableWarning,     setTableWarning]      = useState('');
  const [isSavingTables,   setIsSavingTables]    = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);

  // ── Autosave state ───────────────────────────────────────────
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>('idle');
  // Last successfully persisted snapshot of Group A fields
  const savedDataRef   = useRef<Record<string, unknown>>({});
  // Whether the initial snapshot has been established (prevents premature saves)
  const initializedRef = useRef(false);
  // Debounce timer
  const debounceTimer  = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Request-serialization: tracks whether a save is in flight
  const savingRef      = useRef(false);
  // Stores the latest formData at the time the pending save should run
  const pendingSaveRef = useRef<Record<string, unknown> | null>(null);
  // Saved-indicator auto-clear timer
  const savedClearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Mounted guard
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  // ── Establish initial snapshot from server data ───────────────
  useEffect(() => {
    if (restaurant) {
      setFormData({
        restaurantName:         restaurant.restaurantName         || '',
        restaurantDescription:  restaurant.restaurantDescription  || '',
        restaurantLogo:         restaurant.restaurantLogo         || '',
        whatsappNumber:         restaurant.whatsappNumber         || '',
        contactNumber:          restaurant.contactNumber          || '',
        email:                  restaurant.email                  || '',
        address:                restaurant.address                || '',
        deliveryCharge:         restaurant.deliveryCharge         ?? 0,
        minimumOrderAmount:     restaurant.minimumOrderAmount     ?? 0,
        averagePreparationTime: restaurant.averagePreparationTime ?? 20,
        openingTime:            restaurant.openingTime            || '09:00',
        closingTime:            restaurant.closingTime            || '23:00',
        autoHoursEnabled:       (restaurant as any).autoHoursEnabled ?? false,
        currency:               restaurant.currency               || 'INR',
        countryCode:            ((restaurant as any).countryCode || 'IN').toUpperCase(),
        upiId:                  restaurant.upiId                  || '',
        totalTables:            restaurant.totalTables            ?? 10,
        deliveryPaymentMode:    (restaurant as any).deliveryPaymentMode || 'COD',
        deliveryRadiusKm:       (restaurant as any).deliveryRadiusKm   ?? 0,
        deliveryLatitude:       (restaurant as any).deliveryLatitude   ?? null,
        deliveryLongitude:      (restaurant as any).deliveryLongitude  ?? null,
        gstEnabled:             (restaurant as any).gstEnabled          ?? false,
        sgstRate:               Number((restaurant as any).sgstRate)     || 0,
        cgstRate:               Number((restaurant as any).cgstRate)     || 0,
      } as any);
      setTableError('');
      setTableWarning('');

      // Establish saved snapshot — ONLY on first load, not on every restaurant context update.
      // This prevents context updates (e.g. from Quick Toggles) from wiping unsaved edits.
      if (!initializedRef.current) {
        const snapshot: Record<string, unknown> = {
          restaurantName:         restaurant.restaurantName         || '',
          restaurantDescription:  restaurant.restaurantDescription  || '',
          restaurantLogo:         restaurant.restaurantLogo         || '',
          whatsappNumber:         restaurant.whatsappNumber         || '',
          contactNumber:          restaurant.contactNumber          || '',
          email:                  restaurant.email                  || '',
          address:                restaurant.address                || '',
          deliveryCharge:         restaurant.deliveryCharge         ?? 0,
          minimumOrderAmount:     restaurant.minimumOrderAmount     ?? 0,
          averagePreparationTime: restaurant.averagePreparationTime ?? 20,
          openingTime:            restaurant.openingTime            || '09:00',
          closingTime:            restaurant.closingTime            || '23:00',
          autoHoursEnabled:       (restaurant as any).autoHoursEnabled ?? false,
          currency:               restaurant.currency               || 'INR',
          countryCode:            ((restaurant as any).countryCode || 'IN').toUpperCase(),
          upiId:                  restaurant.upiId                  || '',
          deliveryPaymentMode:    (restaurant as any).deliveryPaymentMode || 'COD',
          deliveryRadiusKm:       (restaurant as any).deliveryRadiusKm ?? 0,
          deliveryLatitude:       (restaurant as any).deliveryLatitude ?? null,
          deliveryLongitude:      (restaurant as any).deliveryLongitude ?? null,
          gstEnabled:             (restaurant as any).gstEnabled          ?? false,
          sgstRate:               Number((restaurant as any).sgstRate)     || 0,
          cgstRate:               Number((restaurant as any).cgstRate)     || 0,
        };
        savedDataRef.current = snapshot;
        initializedRef.current = true;
        setAutosaveStatus('idle');
      } else {
        // After first load, only sync autoHoursEnabled in savedDataRef so autosave
        // does not detect a false diff when the server resets it via manual toggleOpen.
        savedDataRef.current = {
          ...savedDataRef.current,
          autoHoursEnabled: (restaurant as any).autoHoursEnabled ?? false,
        };
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant]);

  const set = (key: string, value: any) =>
    setFormData((prev) => ({ ...prev, [key]: value }));

  // ── Core save executor (serialized) ─────────────────────────
  // Runs immediately: takes a snapshot, sends it, updates savedDataRef.
  // If another change arrived while saving, recursively processes it.
  const executeSave = useCallback(async (snapshot: Record<string, unknown>) => {
    if (!mountedRef.current) return;
    const diff = buildDiff(snapshot, savedDataRef.current);
    if (Object.keys(diff).length === 0) {
      savingRef.current = false;
      if (mountedRef.current) setAutosaveStatus('idle');
      return;
    }

    if (mountedRef.current) setAutosaveStatus('saving');
    const result = await updateSettingsPartial(diff);

    if (!mountedRef.current) return;

    if (result.success) {
      // Advance saved snapshot only for fields we just sent
      savedDataRef.current = { ...savedDataRef.current, ...diff };

      // Check if more changes accumulated while saving
      const latestPending = pendingSaveRef.current;
      pendingSaveRef.current = null;

      const remaining = latestPending ? buildDiff(latestPending, savedDataRef.current) : {};
      if (latestPending && Object.keys(remaining).length > 0) {
        // More unsaved changes — process immediately
        await executeSave(latestPending);
      } else {
        savingRef.current = false;
        setAutosaveStatus('saved');
        if (savedClearTimer.current) clearTimeout(savedClearTimer.current);
        savedClearTimer.current = setTimeout(() => {
          if (mountedRef.current) setAutosaveStatus('idle');
        }, 2000);
      }
    } else {
      savingRef.current = false;
      setAutosaveStatus('error');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateSettingsPartial]);

  // ── Autosave trigger — fires when formData changes ───────────
  useEffect(() => {
    // Guard: do not save during initial loading or before snapshot is established
    if (!initializedRef.current || isLoading) return;

    const current = formData as unknown as Record<string, unknown>;
    const diff = buildDiff(current, savedDataRef.current);
    if (Object.keys(diff).length === 0) return; // nothing changed

    // Determine the longest debounce needed for all changed fields
    const delay = Math.max(...Object.keys(diff).map(debounceFor));

    setAutosaveStatus('pending');

    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      const snapshot = { ...(formData as unknown as Record<string, unknown>) };
      if (savingRef.current) {
        // A save is already running — record the latest state for processing after
        pendingSaveRef.current = snapshot;
      } else {
        savingRef.current = true;
        executeSave(snapshot);
      }
    }, delay);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  // formData is the only real dependency; others are stable refs/callbacks
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData]);

  // ── Cleanup on unmount ───────────────────────────────────────
  useEffect(() => {
    return () => {
      if (debounceTimer.current)   clearTimeout(debounceTimer.current);
      if (savedClearTimer.current) clearTimeout(savedClearTimer.current);
    };
  }, []);

  // ── Save Now (manual fallback) ────────────────────────────────
  const handleSaveNow = useCallback(async () => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    const snapshot = { ...(formData as unknown as Record<string, unknown>) };
    if (savingRef.current) {
      pendingSaveRef.current = snapshot;
      return;
    }
    savingRef.current = true;
    await executeSave(snapshot);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, executeSave]);

  // Derived: are there unsaved changes?
  const isDirty = initializedRef.current &&
    Object.keys(buildDiff(formData as unknown as Record<string, unknown>, savedDataRef.current)).length > 0;

  // ── Validate totalTables client-side ────────────────────────
  const validateTables = (val: number): string => {
    if (!Number.isInteger(val) || isNaN(val)) return 'Total tables must be a whole number.';
    if (val < 1)   return 'Total tables must be at least 1.';
    if (val > 200) return 'Total tables cannot exceed 200.';
    return '';
  };

  const handleTableChange = (val: number) => {
    set('totalTables', val);
    setTableError(validateTables(val));
    setTableWarning('');
  };

  // ── Save only totalTables (separate save button) ─────────────
  const handleSaveTables = async () => {
    const err = validateTables(formData.totalTables);
    if (err) { setTableError(err); return; }

    setIsSavingTables(true);
    setTableWarning('');
    setTableError('');

    try {
      await API.put('/settings', { totalTables: formData.totalTables });
      await refreshRestaurant();
      toast.success(`Table count updated to ${formData.totalTables}`);
    } catch (error: any) {
      const msg    = error?.response?.data?.message || 'Failed to update table count';
      const status = error?.response?.status;
      if (status === 409) {
        // Unsafe reduce — show warning, do NOT save
        setTableWarning(msg);
      } else {
        toast.error(msg);
      }
    } finally {
      setIsSavingTables(false);
    }
  };

  const handleToggleRestaurant = async () => {
    const wasOpen = restaurant?.shopOpen;
    await toggleOpen();
    toast.success(wasOpen ? 'Restaurant closed' : 'Restaurant opened');
  };

  const handleToggleFeedback = async () => {
    const wasEnabled = restaurant?.feedbackEnabled;
    await toggleFeedback();
    toast.success(wasEnabled ? 'Feedback disabled' : 'Feedback enabled');
  };

  const handleToggleWhatsapp = async () => {
    const wasEnabled = restaurant?.whatsappNotificationsEnabled;
    await toggleWhatsapp();
    toast.success(wasEnabled ? 'WhatsApp disabled' : 'WhatsApp enabled');
  };

  const handleToggleOnlineDelivery = async () => {
    const wasEnabled = (restaurant as any)?.onlineDeliveryEnabled !== false;
    await toggleOnlineDelivery();
    toast.success(wasEnabled ? 'Online delivery disabled' : 'Online delivery enabled');
  };

  if (isLoading) return (
    <div className="animate-pulse space-y-6">
      <div className="skeleton h-8 w-48" />
      <div className="card p-6 space-y-4">
        {[1, 2, 3].map((i) => <div key={i} className="skeleton h-12 w-full" />)}
      </div>
    </div>
  );

  const ToggleCard = ({
    icon: Icon, iconBgActive, iconColorActive, iconBgInactive, iconColorInactive,
    label, activeText, inactiveText, activeTextColor, inactiveTextColor,
    toggleColor, isOn, onToggle,
  }: any) => (
    <div className="p-4 rounded-xl bg-secondary-50 dark:bg-secondary-700/50">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isOn ? iconBgActive : iconBgInactive}`}>
            <Icon className={`w-5 h-5 ${isOn ? iconColorActive : iconColorInactive}`} />
          </div>
          <div>
            <p className="font-medium text-secondary-900 dark:text-white">{label}</p>
            <p className={`text-sm ${isOn ? activeTextColor : inactiveTextColor}`}>{isOn ? activeText : inactiveText}</p>
          </div>
        </div>
        <button type="button" onClick={onToggle} className={`p-1 transition-transform ${isOn ? toggleColor : 'text-secondary-400'}`}>
          {isOn ? <ToggleRight className="w-10 h-10" /> : <ToggleLeft className="w-10 h-10" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Page header + autosave status indicator */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Settings</h1>
          <p className="text-secondary-500 dark:text-secondary-400">Manage your restaurant settings</p>
        </div>
        {/* Status indicator — subtle, non-blocking */}
        <div className="flex items-center gap-2 shrink-0">
          {autosaveStatus === 'pending' && (
            <span className="flex items-center gap-1.5 text-xs text-secondary-400 dark:text-secondary-500">
              <span className="w-2 h-2 rounded-full bg-secondary-300 dark:bg-secondary-600 animate-pulse" />
              Unsaved changes
            </span>
          )}
          {autosaveStatus === 'saving' && (
            <span className="flex items-center gap-1.5 text-xs text-secondary-500 dark:text-secondary-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Saving…
            </span>
          )}
          {autosaveStatus === 'saved' && (
            <span className="flex items-center gap-1.5 text-xs text-success-600 dark:text-success-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Saved
            </span>
          )}
          {autosaveStatus === 'error' && (
            <button
              onClick={handleSaveNow}
              className="flex items-center gap-1.5 text-xs text-danger-600 dark:text-danger-400 hover:underline"
            >
              <AlertCircle className="w-3.5 h-3.5" />
              Save failed — Retry
            </button>
          )}
          {/* Save Now button — shown when dirty or error */}
          {(isDirty || autosaveStatus === 'error') && autosaveStatus !== 'saving' && (
            <button
              onClick={handleSaveNow}
              disabled={autosaveStatus === 'saving'}
              className="btn btn-primary text-xs py-1.5 px-3 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Save Now
            </button>
          )}
        </div>
      </div>

      {/* ── Quick Toggles ── */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="card p-6">
        <h2 className="text-lg font-semibold text-secondary-900 dark:text-white mb-4">Quick Controls</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <ToggleCard
            icon={Store}
            iconBgActive="bg-success-100 dark:bg-success-900/30"
            iconColorActive="text-success-600"
            iconBgInactive="bg-danger-100 dark:bg-danger-900/30"
            iconColorInactive="text-danger-600"
            label="Restaurant"
            activeText="Open"
            inactiveText="Closed"
            activeTextColor="text-success-600"
            inactiveTextColor="text-danger-600"
            toggleColor="text-success-500"
            isOn={restaurant?.shopOpen}
            onToggle={handleToggleRestaurant}
          />
          <ToggleCard
            icon={Star}
            iconBgActive="bg-primary-100 dark:bg-primary-900/30"
            iconColorActive="text-primary-600"
            iconBgInactive="bg-secondary-200 dark:bg-secondary-600"
            iconColorInactive="text-secondary-400"
            label="Feedback"
            activeText="Enabled"
            inactiveText="Disabled"
            activeTextColor="text-primary-600"
            inactiveTextColor="text-secondary-500"
            toggleColor="text-primary-500"
            isOn={restaurant?.feedbackEnabled}
            onToggle={handleToggleFeedback}
          />
          <ToggleCard
            icon={MessageCircle}
            iconBgActive="bg-success-100 dark:bg-success-900/30"
            iconColorActive="text-success-600"
            iconBgInactive="bg-secondary-200 dark:bg-secondary-600"
            iconColorInactive="text-secondary-400"
            label="WhatsApp"
            activeText="Enabled"
            inactiveText="Disabled"
            activeTextColor="text-success-600"
            inactiveTextColor="text-secondary-500"
            toggleColor="text-success-500"
            isOn={restaurant?.whatsappNotificationsEnabled}
            onToggle={handleToggleWhatsapp}
          />
          <ToggleCard
            icon={Truck}
            iconBgActive="bg-primary-100 dark:bg-primary-900/30"
            iconColorActive="text-primary-600"
            iconBgInactive="bg-secondary-200 dark:bg-secondary-600"
            iconColorInactive="text-secondary-400"
            label="Online Delivery"
            activeText="Available"
            inactiveText="Disabled"
            activeTextColor="text-primary-600"
            inactiveTextColor="text-secondary-500"
            toggleColor="text-primary-500"
            isOn={(restaurant as any)?.onlineDeliveryEnabled !== false}
            onToggle={handleToggleOnlineDelivery}
          />
        </div>
      </motion.div>

      <div className="space-y-6">
        {/* ── Restaurant Information ── */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="card p-6">
          <h2 className="text-lg font-semibold text-secondary-900 dark:text-white mb-6">Restaurant Information</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

            <div>
              <label className="label">Restaurant Name *</label>
              <div className="relative">
                <Store className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="text" value={formData.restaurantName} onChange={(e) => set('restaurantName', e.target.value)} className="input pl-12" placeholder="My Restaurant" required />
              </div>
            </div>

            <div>
              <label className="label">Logo URL</label>
              <div className="relative">
                <Camera className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="url" value={formData.restaurantLogo} onChange={(e) => set('restaurantLogo', e.target.value)} className="input pl-12" placeholder="https://example.com/logo.png" />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="label">Description</label>
              <textarea value={formData.restaurantDescription} onChange={(e) => set('restaurantDescription', e.target.value)} className="input min-h-[90px]" placeholder="Describe your restaurant…" />
            </div>

            <div>
              <label className="label">Contact Number</label>
              <div className="relative">
                <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="tel" value={formData.contactNumber} onChange={(e) => set('contactNumber', e.target.value)} className="input pl-12" placeholder="+91 XXXXX XXXXX" />
              </div>
            </div>

            <div>
              <label className="label">WhatsApp Number</label>
              <div className="relative">
                <MessageCircle className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="tel" value={formData.whatsappNumber} onChange={(e) => set('whatsappNumber', e.target.value)} className="input pl-12" placeholder="+91 XXXXX XXXXX" />
              </div>
            </div>

            <div>
              <label className="label">Email</label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="email" value={formData.email} onChange={(e) => set('email', e.target.value)} className="input pl-12" placeholder="restaurant@example.com" />
              </div>
            </div>

            <div>
              <label className="label">Currency</label>
              <select value={formData.currency} onChange={(e) => set('currency', e.target.value)} className="input">
                <option value="INR">INR – Indian Rupee (₹)</option>
                <option value="USD">USD – US Dollar ($)</option>
                <option value="EUR">EUR – Euro (€)</option>
                <option value="GBP">GBP – British Pound (£)</option>
                <option value="AED">AED – UAE Dirham</option>
              </select>
            </div>

            <div>
              <label className="label">Country</label>
              <select value={formData.countryCode} onChange={(e) => set('countryCode', e.target.value)} className="input">
                <option value="IN">India (IN)</option>
                <option value="US">United States (US)</option>
                <option value="CA">Canada (CA)</option>
                <option value="GB">United Kingdom (GB)</option>
                <option value="AE">United Arab Emirates (AE)</option>
                <option value="AU">Australia (AU)</option>
                <option value="SG">Singapore (SG)</option>
                <option value="DE">Germany (DE)</option>
                <option value="FR">France (FR)</option>
                <option value="SA">Saudi Arabia (SA)</option>
              </select>
              <p className="text-xs text-secondary-400 mt-1">
                Used to format customer phone numbers for WhatsApp notifications.
              </p>
            </div>

            <div className="md:col-span-2">
              <label className="label">Address</label>
              <div className="relative">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="text" value={formData.address} onChange={(e) => set('address', e.target.value)} className="input pl-12" placeholder="123 Food Street, City, State" />
              </div>
            </div>

          </div>
        </motion.div>

        {/* ── Operational Settings ── */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="card p-6">
          <h2 className="text-lg font-semibold text-secondary-900 dark:text-white mb-6">Operational Settings</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

            <div>
              <label className="label">Opening Time</label>
              <div className="relative">
                <Clock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="time" value={formData.openingTime} onChange={(e) => set('openingTime', e.target.value)} className="input pl-12" />
              </div>
            </div>

            <div>
              <label className="label">Closing Time</label>
              <div className="relative">
                <Clock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input type="time" value={formData.closingTime} onChange={(e) => set('closingTime', e.target.value)} className="input pl-12" />
              </div>
            </div>

            {/* Auto-hours toggle — spans both columns */}
            <div className="md:col-span-2 flex items-start justify-between gap-4 p-4 rounded-xl bg-secondary-50 dark:bg-secondary-700/40 border border-secondary-200 dark:border-secondary-700">
              <div>
                <p className="font-medium text-secondary-900 dark:text-white text-sm">Auto Open/Close</p>
                <p className="text-xs text-secondary-500 dark:text-secondary-400 mt-0.5">
                  Automatically open and close your shop at the times above. Turn this OFF to control it manually with the toggle on the sidebar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => set('autoHoursEnabled' as any, !(formData as any).autoHoursEnabled)}
                className={`shrink-0 relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  (formData as any).autoHoursEnabled ? 'bg-primary-600' : 'bg-secondary-300 dark:bg-secondary-600'
                }`}
              >
                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  (formData as any).autoHoursEnabled ? 'translate-x-6' : 'translate-x-1'
                }`} />
              </button>
            </div>

            <div>
              <label className="label">Average Preparation Time (minutes)</label>
              <div className="relative">
                <Timer className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input
                  type="number" min={1} max={120}
                  value={formData.averagePreparationTime}
                  onChange={(e) => set('averagePreparationTime', Number(e.target.value))}
                  className="input pl-12" placeholder="20"
                />
              </div>
            </div>

            <div>
              <label className="label">Delivery Charge (₹)</label>
              <div className="relative">
                <IndianRupee className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input
                  type="number" min={0} step={0.5}
                  value={formData.deliveryCharge}
                  onChange={(e) => set('deliveryCharge', Number(e.target.value))}
                  className="input pl-12" placeholder="0"
                />
              </div>
            </div>

            <div>
              <label className="label">Delivery Payment Mode</label>
              {/* PAYMENT_FIRST and BOTH require Razorpay credentials to be configured
                  in the Platform Admin panel. Disable them if no Key ID is set. */}
              {!(restaurant as any)?.razorpayKeyId && (
                <p className="text-xs text-amber-600 dark:text-amber-400 mb-1.5 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Online payment options require Razorpay credentials. Contact your platform admin to configure them.
                </p>
              )}
              <select
                value={(formData as any).deliveryPaymentMode || 'COD'}
                onChange={(e) => set('deliveryPaymentMode' as any, e.target.value)}
                className="input"
              >
                <option value="COD">Cash on Delivery</option>
                <option
                  value="PAYMENT_FIRST"
                  disabled={!(restaurant as any)?.razorpayKeyId}
                >
                  Payment First (Online){!(restaurant as any)?.razorpayKeyId ? ' — Razorpay not configured' : ''}
                </option>
                <option
                  value="BOTH"
                  disabled={!(restaurant as any)?.razorpayKeyId}
                >
                  Both (Customer Chooses){!(restaurant as any)?.razorpayKeyId ? ' — Razorpay not configured' : ''}
                </option>
              </select>
              <p className="text-xs text-secondary-400 mt-1">
                {(formData as any).deliveryPaymentMode === 'PAYMENT_FIRST'
                  ? 'Customers must pay online before the order is sent to you.'
                  : (formData as any).deliveryPaymentMode === 'BOTH'
                  ? 'Customers can choose between online payment or cash on delivery.'
                  : 'Customers pay when the delivery arrives.'}
              </p>
            </div>

            <div>
              <label className="label">Minimum Order Amount (₹)</label>
              <div className="relative">
                <ShoppingCart className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input
                  type="number" min={0} step={1}
                  value={formData.minimumOrderAmount}
                  onChange={(e) => set('minimumOrderAmount', Number(e.target.value))}
                  className="input pl-12" placeholder="0"
                />
              </div>
            </div>

            <div>
              <label className="label">UPI ID (for QR payments)</label>
              <div className="relative">
                <IndianRupee className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input
                  type="text"
                  value={formData.upiId}
                  onChange={(e) => set('upiId', e.target.value)}
                  className="input pl-12" placeholder="yourname@upi"
                />
              </div>
              <p className="text-xs text-secondary-400 mt-1">Used to generate UPI QR codes on bills</p>
            </div>

            {/* Delivery radius */}
            <div>
              <label className="label">Delivery Radius (km)</label>
              <div className="relative">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                <input
                  type="number" min={0} step={0.5}
                  value={(formData as any).deliveryRadiusKm ?? 0}
                  onChange={(e) => set('deliveryRadiusKm' as any, Number(e.target.value))}
                  className="input pl-12" placeholder="0"
                />
              </div>
              <p className="text-xs text-secondary-400 mt-1">0 = no limit. Enter your restaurant's GPS coordinates below to enable radius enforcement.</p>
            </div>

            {/* Restaurant GPS — with "Use My Location" button */}
            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-2">
                <label className="label mb-0">Restaurant GPS Coordinates</label>
                <button
                  type="button"
                  disabled={detectingLocation}
                  onClick={() => {
                    if (!navigator.geolocation) {
                      toast.error('Geolocation is not supported by your browser.');
                      return;
                    }
                    setDetectingLocation(true);
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        set('deliveryLatitude' as any, pos.coords.latitude);
                        set('deliveryLongitude' as any, pos.coords.longitude);
                        toast.success(`Location detected: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
                        setDetectingLocation(false);
                      },
                      (err) => {
                        if (err.code === 1) toast.error(
                          'Location blocked. Go to your browser address bar → click the lock icon → set Location to "Allow", then try again.',
                          { duration: 6000 }
                        );
                        else toast.error('Could not detect location. Please enter coordinates manually.');
                        setDetectingLocation(false);
                      },
                      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
                    );
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-500/10 text-primary-600 dark:text-primary-400 hover:bg-primary-500/20 text-xs font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <MapPin className={`w-3.5 h-3.5 ${detectingLocation ? 'animate-pulse' : ''}`} />
                  {detectingLocation ? 'Detecting…' : 'Use My Location'}
                </button>
              </div>
              <p className="text-xs text-secondary-400 mb-3">
                Required for delivery radius enforcement. Click "Use My Location" to auto-fill, or enter manually.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-secondary-500 dark:text-secondary-400 mb-1 block">Latitude</label>
                  <div className="relative">
                    <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-secondary-400" />
                    <input
                      type="number" step="any" min={-90} max={90}
                      value={(formData as any).deliveryLatitude ?? ''}
                      onChange={(e) => set('deliveryLatitude' as any, e.target.value ? Number(e.target.value) : null)}
                      className="input pl-10" placeholder="e.g. 19.0760"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-secondary-500 dark:text-secondary-400 mb-1 block">Longitude</label>
                  <div className="relative">
                    <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-secondary-400" />
                    <input
                      type="number" step="any" min={-180} max={180}
                      value={(formData as any).deliveryLongitude ?? ''}
                      onChange={(e) => set('deliveryLongitude' as any, e.target.value ? Number(e.target.value) : null)}
                      className="input pl-10" placeholder="e.g. 72.8777"
                    />
                  </div>
                </div>
              </div>
              {(formData as any).deliveryLatitude && (formData as any).deliveryLongitude && (
                <p className="text-xs text-success-600 dark:text-success-400 mt-2 flex items-center gap-1">
                  <span>✓</span> Location set: {Number((formData as any).deliveryLatitude).toFixed(5)}, {Number((formData as any).deliveryLongitude).toFixed(5)}
                </p>
              )}
            </div>

          </div>
        </motion.div>

        {/* ── GST Configuration ── */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="card p-6">
          <h2 className="text-lg font-semibold text-secondary-900 dark:text-white mb-6">GST Configuration</h2>

          {/* Enable/Disable toggle */}
          <div className="mb-5">
            <ToggleCard
              icon={IndianRupee}
              iconBgActive="bg-success-100 dark:bg-success-900/30"
              iconColorActive="text-success-600"
              iconBgInactive="bg-secondary-200 dark:bg-secondary-600"
              iconColorInactive="text-secondary-400"
              label="GST on Bills"
              activeText="Enabled — SGST + CGST will be added to bills"
              inactiveText="Disabled — no GST added to bills"
              activeTextColor="text-success-600"
              inactiveTextColor="text-secondary-500"
              toggleColor="text-success-500"
              isOn={(formData as any).gstEnabled}
              onToggle={() => set('gstEnabled' as any, !(formData as any).gstEnabled)}
            />
          </div>

          {/* Rate inputs — only shown when GST is enabled */}
          {(formData as any).gstEnabled && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="label">SGST Rate (%)</label>
                <div className="relative">
                  <IndianRupee className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.01}
                    value={(formData as any).sgstRate === 0 ? '' : (formData as any).sgstRate}
                    onChange={(e) => {
                      const raw = e.target.value;
                      // Store as number — Number('') = 0, Number('2.5') = 2.5
                      // Leading zeros like '02.5' are stripped by Number() → 2.5
                      const parsed = raw === '' ? 0 : parseFloat(raw);
                      set('sgstRate' as any, isNaN(parsed) ? 0 : parsed);
                    }}
                    onBlur={(e) => {
                      // On blur, normalise the displayed value (removes leading zeros)
                      const parsed = parseFloat(e.target.value);
                      set('sgstRate' as any, isNaN(parsed) ? 0 : parsed);
                    }}
                    className="input pl-12"
                    placeholder="2.5"
                  />
                </div>
                <p className="text-xs text-secondary-400 mt-1">State GST rate — typically 2.5%</p>
              </div>
              <div>
                <label className="label">CGST Rate (%)</label>
                <div className="relative">
                  <IndianRupee className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.01}
                    value={(formData as any).cgstRate === 0 ? '' : (formData as any).cgstRate}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const parsed = raw === '' ? 0 : parseFloat(raw);
                      set('cgstRate' as any, isNaN(parsed) ? 0 : parsed);
                    }}
                    onBlur={(e) => {
                      const parsed = parseFloat(e.target.value);
                      set('cgstRate' as any, isNaN(parsed) ? 0 : parsed);
                    }}
                    className="input pl-12"
                    placeholder="2.5"
                  />
                </div>
                <p className="text-xs text-secondary-400 mt-1">Central GST rate — typically 2.5%</p>
              </div>
            </div>
          )}

          {!(formData as any).gstEnabled && (
            <p className="text-sm text-secondary-400 dark:text-secondary-500">
              GST is disabled. Bills will show subtotal as the final amount.
            </p>
          )}
        </motion.div>

      </div>

      {/* ── Table Management (separate save — own validation) ── */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="card p-6 max-w-4xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-9 h-9 rounded-xl bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center">
            <Table2 className="w-5 h-5 text-primary-600 dark:text-primary-400" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-secondary-900 dark:text-white">Table Management</h2>
            <p className="text-xs text-secondary-400 dark:text-secondary-500">
              Controls the number of tables available in your restaurant.
              Currently: <strong className="text-secondary-700 dark:text-secondary-200">{restaurant?.totalTables ?? 10} tables</strong>
            </p>
          </div>
        </div>

        <div className="max-w-xs space-y-4">
          <div>
            <label className="label">Total Tables</label>
            <div className="relative">
              <Table2 className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-400" />
              <input
                type="number"
                min={1}
                max={200}
                step={1}
                value={formData.totalTables}
                onChange={(e) => handleTableChange(
                  e.target.value === '' ? 0 : Math.floor(Number(e.target.value))
                )}
                className={`input pl-12 ${tableError ? 'border-danger-500' : ''}`}
                placeholder="10"
              />
            </div>
            <p className="text-xs text-secondary-400 mt-1">
              Allowed range: 1–200 tables. Changes take effect immediately for new orders.
            </p>

            {/* Validation error */}
            {tableError && (
              <div className="flex items-start gap-2 mt-2 p-3 rounded-xl bg-danger-50 dark:bg-danger-900/20 border border-danger-200 dark:border-danger-800">
                <AlertTriangle className="w-4 h-4 text-danger-600 dark:text-danger-400 shrink-0 mt-0.5" />
                <p className="text-sm text-danger-600 dark:text-danger-400">{tableError}</p>
              </div>
            )}

            {/* Unsafe reduce warning */}
            {tableWarning && (
              <div className="flex items-start gap-2 mt-2 p-3 rounded-xl bg-warning-50 dark:bg-warning-900/20 border border-warning-200 dark:border-warning-800">
                <AlertTriangle className="w-4 h-4 text-warning-600 dark:text-warning-400 shrink-0 mt-0.5" />
                <p className="text-sm text-warning-700 dark:text-warning-300">{tableWarning}</p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleSaveTables}
            disabled={isSavingTables || !!tableError}
            className="btn btn-primary"
          >
            {isSavingTables
              ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</>
              : <><Save className="w-4 h-4" /> Save Table Count</>
            }
          </button>
        </div>
      </motion.div>

      {/* ── Meta WhatsApp (Phase 16 — visibility/onboarding/sync only) ── */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="max-w-4xl">
        <MetaWhatsAppSection />
      </motion.div>

      {/* ── Login Links ── */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="card p-6 max-w-4xl">
        <h2 className="text-lg font-semibold text-secondary-900 dark:text-white mb-2">Login Links</h2>
        <p className="text-sm text-secondary-500 dark:text-secondary-400 mb-4">Share these links with your staff and customers to give them quick access to FlowUp.</p>
        <div className="space-y-4">
          <LoginLinkCard
            label="Staff / Waiter Login"
            url={`${WAITER_APP_URL}/login`}
          />
          <LoginLinkCard
            label="Staff Signup"
            url={`${WAITER_APP_URL}/signup?restaurant=${restaurant?.restaurantId || ''}`}
            description="Share this link with new staff so they can submit a registration request. You will receive a notification and can approve or reject them from Staff → Pending."
          />
          <LoginLinkCard
            label="Customer Ordering"
            url={buildCustomerUrl({
              restaurantSlug: (restaurant as any)?.restaurantSlug,
              restaurantId: restaurant?.restaurantId,
            })}
          />
        </div>
      </motion.div>
    </div>
  );
}

function LoginLinkCard({ label, url, description }: { label: string; url: string; description?: string }) {
  const handleCopy = () => {
    navigator.clipboard.writeText(url).then(() => {
      toast.success(`${label} link copied`);
    }).catch(() => {
      toast.error('Failed to copy');
    });
  };

  return (
    <div className="rounded-xl bg-secondary-50 dark:bg-secondary-700/50 p-3 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-secondary-900 dark:text-white">{label}</p>
          <p className="text-xs text-secondary-500 dark:text-secondary-400 font-mono truncate mt-0.5">{url}</p>
        </div>
        <button onClick={handleCopy} className="btn btn-secondary text-xs py-1.5 px-3 shrink-0">
          Copy Link
        </button>
      </div>
      {description && (
        <p className="text-xs text-secondary-400 dark:text-secondary-500 leading-relaxed">{description}</p>
      )}
    </div>
  );
}
