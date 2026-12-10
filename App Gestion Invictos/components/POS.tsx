import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Product,
  SaleItem,
  Sale,
  User,
  AppConfig,
  CategoryItem,
  ItemDiscountType,
  PaymentMethod,
  SalePaymentMethod,
  PaymentAllocation,
  ReceivableInstallment,
  CheckoutReturnCredit,
  StoreVoucher,
} from '../types';
import {
  ShoppingCart,
  Minus,
  Plus,
  Trash,
  CheckCircle,
  Percent,
  DollarSign,
  Loader2,
  Camera,
  AlertTriangle,
  Banknote,
  CreditCard,
  Landmark,
  WalletCards,
  X,
  Search,
  ChevronDown,
  ChevronUp,
  Barcode,
  PackagePlus,
  Shirt,
  Megaphone,
  CalendarClock,
  UserRound,
  ArrowLeftRight,
  RotateCcw,
} from 'lucide-react';
import { StorageService } from '../services/storageService';
import { allocateVouchers } from '../services/saleVouchers';
import { normalizeVoucherCode } from '../services/voucherCodes';
import { newVoucherCode } from '../services/voucherCodes';
import BarcodeScannerModal from './BarcodeScannerModal';
import VariantLookupModal from './VariantLookupModal';
import SaleReceiptModal from './SaleReceiptModal';
import POSReturnCreditModal from './POSReturnCreditModal';
import VoucherReceipt from './VoucherReceipt';

interface POSProps {
  products: Product[];
  onSaleComplete: () => void;
  currentUser: User;
}

type MixedPaymentState = Record<PaymentMethod, string>;

interface AccountInstallmentDraft {
  dueDate: string;
  amount: string;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const POS: React.FC<POSProps> = ({ products, onSaleComplete, currentUser }) => {
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [checkoutReturns, setCheckoutReturns] = useState<CheckoutReturnCredit[]>([]);
  const [addChoiceOpen, setAddChoiceOpen] = useState(false);
  const [returnCreditModalOpen, setReturnCreditModalOpen] = useState(false);
  const [refundMethod, setRefundMethod] = useState<Exclude<PaymentMethod, 'account'>>('cash');
  const [refundReceiptNumber, setRefundReceiptNumber] = useState('');
  const [creditAsVoucher, setCreditAsVoucher] = useState(false);
  const [voucherCode, setVoucherCode] = useState('');
  const [vouchers, setVouchers] = useState<StoreVoucher[]>([]);
  const [voucherLimits, setVoucherLimits] = useState<Record<string, string>>({});
  const [voucherError, setVoucherError] = useState('');
  const [voucherBusy, setVoucherBusy] = useState(false);
  const [voucherPanelOpen, setVoucherPanelOpen] = useState(false);
  const [giftAmount, setGiftAmount] = useState('');
  const [giftGiver, setGiftGiver] = useState('');
  const [giftRecipient, setGiftRecipient] = useState('');
  const [giftDedication, setGiftDedication] = useState('');
  const [giftMethod, setGiftMethod] = useState<'cash'|'debit'|'card'|'transfer'>('cash');
  const [receiptVoucher, setReceiptVoucher] = useState<StoreVoucher | null>(null);
  // Aviso del último canje confirmado, conservado si Caja vuelve a montarse al actualizar datos.
  const [lastVoucherPayment, setLastVoucherPayment] = useState<{amount: number; balance: number; code: string; kind: 'gift_card' | 'credit_note'}[] | null>(() => {
    try {
      const stored = sessionStorage.getItem('invictos_last_voucher_payment');
      const parsed = stored ? JSON.parse(stored) : null;
      return parsed ? (Array.isArray(parsed) ? parsed : [parsed]) : null;
    } catch { return null; }
  });
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  // Imputación administrativa de una venta.
  const [saleUsers, setSaleUsers] = useState<User[]>([currentUser]);
  const [saleUserId, setSaleUserId] = useState(currentUser.id);

  const toDateTimeLocalValue = (date: Date): string => {
    const pad = (value: number) => String(value).padStart(2, '0');

    return `${date.getFullYear()}-${pad(
      date.getMonth() + 1,
    )}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
      date.getMinutes(),
    )}`;
  };

  const parseDateTimeLocal = (value: string): number => {
    const [datePart, timePart] = value.split('T');

    if (!datePart || !timePart) return NaN;

    const [year, month, day] = datePart.split('-').map(Number);
    const [hour, minute] = timePart.split(':').map(Number);

    return new Date(
      year,
      month - 1,
      day,
      hour,
      minute,
      0,
      0,
    ).getTime();
  };

  const [saleDateTime, setSaleDateTime] = useState(
    toDateTimeLocalValue(new Date()),
  );

  // Cliente opcional. Sirve para localizar luego la venta por nombre.
  const [saleCustomerName, setSaleCustomerName] = useState('');

  // Selector de productos en formato lista
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [letterFilter, setLetterFilter] = useState<string>('ALL');
  const productSearchRef = useRef<HTMLInputElement | null>(null);

  const [paymentMethod, setPaymentMethod] =
    useState<SalePaymentMethod>('cash');

  const [mixedPayments, setMixedPayments] =
    useState<MixedPaymentState>({
      cash: '',
      debit: '',
      card: '',
      transfer: '',
      account: '',
    });

  // N.º de comprobante opcional para débito / tarjeta.
  const [paymentReferences, setPaymentReferences] = useState({
    debit: '',
    card: '',
  });

  // Cuenta corriente.
  const [accountCustomerName, setAccountCustomerName] = useState('');
  const [accountCustomerPhone, setAccountCustomerPhone] = useState('');
  const [accountCustomerEmail, setAccountCustomerEmail] = useState('');
  const [accountInstallmentCount, setAccountInstallmentCount] = useState(1);
  const [accountFirstDueDate, setAccountFirstDueDate] = useState('');
  const [accountReminderDays, setAccountReminderDays] = useState(0);
  const [accountInstallments, setAccountInstallments] =
    useState<AccountInstallmentDraft[]>([]);

  const [successMsg, setSuccessMsg] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [config, setConfig] = useState<AppConfig>({
    commissionPercentage: 5,
  });
  const [isProcessing, setIsProcessing] = useState(false);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scanError, setScanError] = useState('');
  const [isVariantLookupOpen, setIsVariantLookupOpen] = useState(false);

  // Última venta: permite generar ticket inmediatamente después de confirmar.
  const [lastSale, setLastSale] = useState<Sale | null>(null);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);

  const toNumber = (value: unknown, fallback = 0): number => {
    const n =
      typeof value === 'string'
        ? Number(value.replace('%', '').replace(',', '.').trim())
        : Number(value);

    return Number.isFinite(n) ? n : fallback;
  };

  const toRate = (value: unknown, fallback: number): number => {
    const n = toNumber(value, fallback);
    if (!Number.isFinite(n)) return fallback;
    if (n < 0) return 0;
    return n;
  };

  const formatMoney = (value: number): string =>
    Number(value || 0).toLocaleString('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });

  const dateToInput = (date: Date): string =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
      2,
      '0',
    )}-${String(date.getDate()).padStart(2, '0')}`;

  const parseLocalDate = (value: string): Date => {
    const [year, month, day] = value.split('-').map(Number);
    const result = new Date(year, month - 1, day, 12, 0, 0, 0);
    return result;
  };

  const addMonthsClamped = (
    value: string,
    monthsToAdd: number,
  ): string => {
    const original = parseLocalDate(value);
    const originalDay = original.getDate();

    const targetYear = original.getFullYear();
    const targetMonth = original.getMonth() + monthsToAdd;

    const lastDay = new Date(
      targetYear,
      targetMonth + 1,
      0,
    ).getDate();

    const result = new Date(
      targetYear,
      targetMonth,
      Math.min(originalDay, lastDay),
      12,
      0,
      0,
      0,
    );

    return dateToInput(result);
  };

  const calculateLine = (
    quantity: number,
    unitPrice: number,
    discountType: ItemDiscountType,
    discountValue: number,
  ) => {
    const originalSubtotal = Math.max(0, quantity * unitPrice);
    const normalizedValue = Math.max(0, discountValue || 0);

    let discountAmount = 0;

    if (discountType === 'percent') {
      const percent = Math.min(normalizedValue, 100);
      discountAmount = originalSubtotal * (percent / 100);
    } else {
      discountAmount = Math.min(normalizedValue, originalSubtotal);
    }

    return {
      originalSubtotal,
      discountAmount,
      subtotal: Math.max(0, originalSubtotal - discountAmount),
    };
  };

  const normalizeCartItem = (
    item: SaleItem,
    updates: Partial<SaleItem> = {},
  ): SaleItem => {
    const merged = { ...item, ...updates };

    const quantity = Math.max(1, toNumber(merged.quantity, 1));
    const priceAtSale = Math.max(0, toNumber(merged.priceAtSale, 0));
    const discountType: ItemDiscountType =
      merged.discountType || 'percent';
    const discountValue = Math.max(
      0,
      toNumber(merged.discountValue, 0),
    );

    const totals = calculateLine(
      quantity,
      priceAtSale,
      discountType,
      discountValue,
    );

    return {
      ...merged,
      quantity,
      priceAtSale,
      discountType,
      discountValue,
      originalSubtotal: totals.originalSubtotal,
      discountAmount: totals.discountAmount,
      subtotal: totals.subtotal,
    };
  };

  useEffect(() => {
    let cancelled = false;

    const loadSaleUsers = async () => {
      if (currentUser.role !== 'admin') {
        setSaleUsers([currentUser]);
        setSaleUserId(currentUser.id);
        return;
      }

      try {
        const users = await StorageService.getUsers();

        if (cancelled) return;

        const sorted = [...users].sort((a, b) => {
          if (a.role !== b.role) {
            return a.role === 'seller' ? -1 : 1;
          }

          return a.name.localeCompare(b.name, 'es');
        });

        const finalUsers = sorted.length ? sorted : [currentUser];

        setSaleUsers(finalUsers);

        if (!finalUsers.some((user) => user.id === saleUserId)) {
          setSaleUserId(currentUser.id);
        }
      } catch (error) {
        console.error('Error cargando usuarios para imputar venta:', error);

        if (!cancelled) {
          setSaleUsers([currentUser]);
          setSaleUserId(currentUser.id);
        }
      }
    };

    void loadSaleUsers();

    return () => {
      cancelled = true;
    };
  }, [currentUser.id, currentUser.role]);

  const effectiveSaleUser =
    saleUsers.find((user) => user.id === saleUserId) || currentUser;

  useEffect(() => {
    const load = async () => {
      try {
        const [conf, cats] = await Promise.all([
          StorageService.getConfig(),
          StorageService.getCategories(),
        ]);

        setConfig(
          conf && typeof conf === 'object'
            ? conf
            : { commissionPercentage: 5 },
        );
        setCategories(Array.isArray(cats) ? cats : []);
      } catch (error) {
        console.error('Error loading config/categories', error);
        setConfig({ commissionPercentage: 5 });
        setCategories([]);
      }
    };

    void load();
  }, []);

  useEffect(() => {
    if (!productPickerOpen) return;

    const timer = window.setTimeout(() => {
      productSearchRef.current?.focus();
    }, 50);

    return () => window.clearTimeout(timer);
  }, [productPickerOpen]);

  const showTemporarySuccess = (message: string) => {
    setSuccessMsg(message);

    window.setTimeout(() => {
      setSuccessMsg('');
    }, 1700);
  };

  const closeProductPicker = () => {
    setProductPickerOpen(false);
    setAddChoiceOpen(false);
    setProductSearch('');
    setLetterFilter('ALL');
  };

  const returnedStockForProduct = (productId: string): number =>
    checkoutReturns.reduce(
      (sum, credit) =>
        credit.returnedItem.returnToStock && credit.returnedItem.productId === productId
          ? sum + Math.max(0, Number(credit.returnedItem.quantity || 0))
          : sum,
      0,
    );

  const addReturnCredit = (credit: CheckoutReturnCredit) => {
    setCheckoutError('');
    setCheckoutReturns((prev) => [...prev, credit]);
    setAddChoiceOpen(false);
    setReturnCreditModalOpen(false);
    showTemporarySuccess(`${credit.returnedItem.productName} agregado como cambio/devolución`);
  };

  const removeReturnCredit = (id: string) => {
    setCheckoutError('');
    setCheckoutReturns((prev) => prev.filter((credit) => credit.id !== id));
  };

  const addToCart = (product: Product) => {
    const stock = toNumber(product.stock, 0);
    const availableStock = stock + returnedStockForProduct(product.id);
    const price = toNumber(product.price, 0);

    if (availableStock <= 0) {
      setCheckoutError(`${product.name} no tiene stock disponible.`);
      return;
    }

    if (price <= 0) {
      setCheckoutError(`${product.name} no tiene un precio válido.`);
      return;
    }

    setCheckoutError('');
    setScanError('');

    let added = false;

    setCart((prev) => {
      const existing = prev.find(
        (item) => item.productId === product.id,
      );

      if (existing) {
        if (existing.quantity >= availableStock) {
          return prev;
        }

        added = true;

        return prev.map((item) =>
          item.productId === product.id
            ? normalizeCartItem(item, {
                quantity: item.quantity + 1,
                salesNote: product.salesNote,
              })
            : item,
        );
      }

      added = true;

      const newItem: SaleItem = {
        productId: product.id,
        productName: product.name,
        quantity: 1,
        priceAtSale: price,
        originalSubtotal: price,
        discountType: 'percent',
        discountValue: 0,
        discountAmount: 0,
        subtotal: price,
        productCode: product.code,
        shortCode: product.shortCode,
        barcode: product.barcode,
        size: product.size,
        color: product.color,
        salesNote: product.salesNote,
      };

      return [...prev, newItem];
    });

    // React actualiza el estado de forma asincrónica. Este mensaje es
    // deliberadamente simple: el control de stock definitivo también
    // se valida al confirmar la venta en StorageService.
    if (added || stock > 0) {
      showTemporarySuccess(
        `${product.name}${
          product.color ? ` · ${product.color}` : ''
        }${product.size ? ` · T. ${product.size}` : ''} agregado`,
      );
    }

    closeProductPicker();
  };

  const handleBarcodeDetected = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;

    setScanError('');
    setCheckoutError('');

    let product = products.find(
      (p) =>
        (p.shortCode || '').trim() === code ||
        (p.barcode || '').trim() === code ||
        (p.code || '').trim().toLowerCase() ===
          code.toLowerCase(),
    );

    if (!product) {
      product =
        (await StorageService.getProductByBarcode(code)) ||
        undefined;
    }

    if (!product) {
      setScanError(
        `No existe un producto registrado con el código ${code}.`,
      );
      return;
    }

    addToCart(product);
  };

  const handleProductSearchEnter = () => {
    const value = productSearch.trim();

    if (!value) return;

    const exact = products.find(
      (product) =>
        (product.shortCode || '').trim() === value ||
        (product.barcode || '').trim() === value ||
        (product.code || '').trim().toLowerCase() ===
          value.toLowerCase(),
    );

    if (exact) {
      addToCart(exact);
    }
  };

  const removeFromCart = (productId: string) => {
    setCheckoutError('');
    setCart((prev) =>
      prev.filter((item) => item.productId !== productId),
    );
  };

  const clearCart = () => {
    if (!cart.length && !checkoutReturns.length) return;

    if (!confirm('¿Vaciar todos los productos y cambios/devoluciones de la operación?')) {
      return;
    }

    setCart([]);
    setCheckoutReturns([]);
    setVouchers([]);
    setVoucherLimits({});
    setVoucherCode('');
    setMixedPayments({
      cash: '',
      debit: '',
      card: '',
      transfer: '',
      account: '',
    });
    setCheckoutError('');
  };

  const updateQuantity = (
    productId: string,
    delta: number,
  ) => {
    setCheckoutError('');

    setCart((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;

        const product = products.find(
          (p) => p.id === productId,
        );
        const maxStock = product
          ? toNumber(product.stock, 0) + returnedStockForProduct(productId)
          : returnedStockForProduct(productId);

        const newQuantity = item.quantity + delta;

        if (
          newQuantity < 1 ||
          newQuantity > maxStock
        ) {
          return item;
        }

        return normalizeCartItem(item, {
          quantity: newQuantity,
        });
      }),
    );
  };

  const updateDiscountType = (
    productId: string,
    discountType: ItemDiscountType,
  ) => {
    setCheckoutError('');

    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? normalizeCartItem(item, {
              discountType,
              discountValue: 0,
            })
          : item,
      ),
    );
  };

  const updateDiscountValue = (
    productId: string,
    value: string,
  ) => {
    const discountValue = Math.max(
      0,
      toNumber(value, 0),
    );

    setCheckoutError('');

    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? normalizeCartItem(item, {
              discountValue,
            })
          : item,
      ),
    );
  };

  const grossSubtotal = cart.reduce(
    (acc, item) =>
      acc +
      toNumber(
        item.originalSubtotal,
        toNumber(item.quantity, 0) *
          toNumber(item.priceAtSale, 0),
      ),
    0,
  );

  const totalDiscount = cart.reduce(
    (acc, item) =>
      acc + toNumber(item.discountAmount, 0),
    0,
  );

  const finalTotal = cart.reduce(
    (acc, item) =>
      acc + toNumber(item.subtotal, 0),
    0,
  );

  const returnCreditTotal = checkoutReturns.reduce(
    (acc, credit) => acc + Math.max(0, Number(credit.originalPaidAmount || credit.returnedItem.totalAmount || 0)),
    0,
  );

  const checkoutTotal = finalTotal - returnCreditTotal;
  const redemptions = allocateVouchers(checkoutTotal, vouchers, voucherLimits);
  const voucherApplied = redemptions.reduce((sum, v) => sum + v.amount, 0);
  const remainingAfterVouchers = Math.max(0, Math.round((checkoutTotal - voucherApplied) * 100) / 100);
  const voucherMode = redemptions.length > 0;
  const invalidVoucherAmount = vouchers.some(v => {
    const raw = voucherLimits[v.code];
    return raw !== undefined && raw !== '' && (!Number.isFinite(Number(raw)) || Number(raw) < 0 || Number(raw) > Number(v.balance));
  });

  const totalUnits = cart.reduce(
    (acc, item) =>
      acc + toNumber(item.quantity, 0),
    0,
  );

  const parsedMixedPayments: PaymentAllocation[] = ([
    {
      method: 'cash',
      amount: Math.max(
        0,
        toNumber(mixedPayments.cash, 0),
      ),
    },
    {
      method: 'debit',
      amount: Math.max(
        0,
        toNumber(mixedPayments.debit, 0),
      ),
      receiptNumber:
        paymentReferences.debit.trim() || undefined,
    },
    {
      method: 'card',
      amount: Math.max(
        0,
        toNumber(mixedPayments.card, 0),
      ),
      receiptNumber:
        paymentReferences.card.trim() || undefined,
    },
    {
      method: 'transfer',
      amount: Math.max(
        0,
        toNumber(mixedPayments.transfer, 0),
      ),
    },
    {
      method: 'account',
      amount: Math.max(
        0,
        toNumber(mixedPayments.account, 0),
      ),
    },
  ] as PaymentAllocation[]).filter(
    (payment) => payment.amount > 0,
  );

  const mixedAssigned = parsedMixedPayments.reduce(
    (acc, payment) => acc + payment.amount,
    0,
  );

  const paymentDifference =
    remainingAfterVouchers - mixedAssigned;

  const mixedPaymentValid =
    Math.abs(paymentDifference) < 0.01;

  const accountAmount =
    remainingAfterVouchers <= 0 ? 0 : paymentMethod === 'account'
      ? remainingAfterVouchers
      : paymentMethod === 'mixed'
        ? Math.max(
            0,
            toNumber(mixedPayments.account, 0),
          )
        : 0;

  // Genera cuotas mensuales iguales. Luego cada vencimiento e importe
  // se puede editar manualmente.
  useEffect(() => {
    if (
      accountAmount <= 0 ||
      !accountFirstDueDate ||
      accountInstallmentCount < 1
    ) {
      setAccountInstallments([]);
      return;
    }

    const count = Math.max(
      1,
      Math.min(60, Math.floor(accountInstallmentCount)),
    );

    const roundedTotal = Math.round(accountAmount * 100);
    const baseCents = Math.floor(roundedTotal / count);
    const remainder = roundedTotal - baseCents * count;

    const drafts: AccountInstallmentDraft[] = Array.from(
      { length: count },
      (_, index) => {
        const cents =
          baseCents + (index === count - 1 ? remainder : 0);

        return {
          dueDate: addMonthsClamped(
            accountFirstDueDate,
            index,
          ),
          amount: (cents / 100).toFixed(2),
        };
      },
    );

    setAccountInstallments(drafts);
  }, [
    accountAmount,
    accountFirstDueDate,
    accountInstallmentCount,
  ]);

  const accountInstallmentsTotal =
    accountInstallments.reduce(
      (acc, installment) =>
        acc + Math.max(0, toNumber(installment.amount, 0)),
      0,
    );

  const accountInstallmentsValid =
    accountAmount <= 0 ||
    (accountCustomerName.trim().length > 0 &&
      accountInstallments.length ===
        Math.max(1, Math.floor(accountInstallmentCount)) &&
      accountInstallments.every(
        (installment) =>
          Boolean(installment.dueDate) &&
          toNumber(installment.amount, 0) > 0,
      ) &&
      Math.abs(accountInstallmentsTotal - accountAmount) < 0.01);

  const setPaymentAndReset = (
    method: SalePaymentMethod,
  ) => {
    setPaymentMethod(method);
    setCheckoutError('');

    if (method !== 'mixed') {
      setMixedPayments({
        cash: '',
        debit: '',
        card: '',
        transfer: '',
        account: '',
      });
    }
  };

  const completeRemainingWith = (
    method: PaymentMethod,
  ) => {
    const others = (
      ['cash', 'debit', 'card', 'transfer', 'account'] as PaymentMethod[]
    )
      .filter((m) => m !== method)
      .reduce(
        (acc, m) =>
          acc +
          Math.max(
            0,
            toNumber(mixedPayments[m], 0),
          ),
        0,
      );

    const remaining = Math.max(
      0,
      remainingAfterVouchers - others,
    );

    setMixedPayments((prev) => ({
      ...prev,
      [method]:
        remaining > 0
          ? remaining.toFixed(2)
          : '',
    }));
  };

  const getPaymentsForSale =
    (): PaymentAllocation[] => {
      if (remainingAfterVouchers <= 0) return [];
      if (paymentMethod === 'mixed') {
        return parsedMixedPayments;
      }

      return [
        {
          method: paymentMethod,
          amount: remainingAfterVouchers,
          receiptNumber:
            paymentMethod === 'debit'
              ? paymentReferences.debit.trim() || undefined
              : paymentMethod === 'card'
                ? paymentReferences.card.trim() || undefined
                : undefined,
        },
      ];
    };

  const handleCheckout = async () => {
    if (cart.length === 0 && checkoutReturns.length === 0) {
      return;
    }

    setCheckoutError('');
    if (voucherBusy || isProcessing) return;
    if (voucherCode.trim() && checkoutTotal > 0) {
      setCheckoutError('Validá el vale antes de registrar la venta.');
      return;
    }
    if (invalidVoucherAmount && checkoutTotal > 0) { setCheckoutError('Revisá los importes de los vales.'); return; }
    if (
      remainingAfterVouchers > 0 &&
      paymentMethod === 'mixed' &&
      !mixedPaymentValid
    ) {
      setCheckoutError(
        paymentDifference > 0
          ? `Faltan asignar $${formatMoney(
              paymentDifference,
            )} en la forma de pago.`
          : `Los pagos superan el total en $${formatMoney(
              Math.abs(paymentDifference),
            )}.`,
      );
      return;
    }

    const selectedSaleTimestamp =
      currentUser.role === 'admin'
        ? parseDateTimeLocal(saleDateTime)
        : Date.now();

    if (
      currentUser.role === 'admin' &&
      !saleUsers.some((user) => user.id === saleUserId)
    ) {
      setCheckoutError('Seleccioná el usuario que realizó la venta.');
      return;
    }

    if (!Number.isFinite(selectedSaleTimestamp) || selectedSaleTimestamp <= 0) {
      setCheckoutError('Ingresá una fecha y hora válida para la venta.');
      return;
    }

    if (
      currentUser.role === 'admin' &&
      selectedSaleTimestamp > Date.now() + 60_000
    ) {
      setCheckoutError('La fecha de la venta no puede estar en el futuro.');
      return;
    }

    if (accountAmount > 0) {
      if (!accountCustomerName.trim()) {
        setCheckoutError(
          'Para una cuenta corriente ingresá el nombre del cliente.',
        );
        return;
      }

      if (!accountFirstDueDate) {
        setCheckoutError(
          'Seleccioná la fecha de vencimiento de la primera cuota.',
        );
        return;
      }

      if (!accountInstallmentsValid) {
        setCheckoutError(
          `Las cuotas deben sumar exactamente $${formatMoney(
            accountAmount,
          )} y tener fecha e importe válidos.`,
        );
        return;
      }
    }

    setIsProcessing(true);
    // El aviso anterior deja de corresponder a esta venta.
    setLastVoucherPayment(null);
    try { sessionStorage.removeItem('invictos_last_voucher_payment'); } catch {}

    try {
      const configRate = toRate(
        config?.commissionPercentage,
        5,
      );

      const userRate = toRate(
        effectiveSaleUser?.commissionPercentage,
        configRate,
      );

      const legacyCreditForCommission = checkoutReturns
        .filter((credit) => credit.origin === 'legacy')
        .reduce((sum, credit) => sum + Math.max(0, Number(credit.originalPaidAmount || 0)), 0);

      const commissionableNewAmount = Math.max(0, finalTotal - legacyCreditForCommission);
      const targetNewCommission = commissionableNewAmount * (userRate / 100);
      let allocatedCommission = 0;

      const itemsWithCommission = cart.map((item, index) => {
        const lineTotal = Math.max(0, toNumber(item.subtotal, 0));
        let commissionAmount = 0;

        if (finalTotal > 0 && targetNewCommission > 0) {
          if (index === cart.length - 1) {
            commissionAmount = Math.max(0, targetNewCommission - allocatedCommission);
          } else {
            commissionAmount = targetNewCommission * (lineTotal / finalTotal);
            allocatedCommission += commissionAmount;
          }
        }

        return { ...item, commissionAmount };
      });

      const saleId = Date.now().toString();

      const receivable =
        accountAmount > 0
          ? {
              customerName: accountCustomerName.trim(),
              customerPhone:
                accountCustomerPhone.trim() || undefined,
              customerEmail:
                accountCustomerEmail.trim() || undefined,
              financedAmount: accountAmount,
              reminderDaysAfterDue: Math.max(
                0,
                Math.floor(toNumber(accountReminderDays, 0)),
              ),
              installments: accountInstallments.map(
                (installment, index): ReceivableInstallment => ({
                  id: `${saleId}-inst-${index + 1}`,
                  number: index + 1,
                  dueDate: parseLocalDate(
                    installment.dueDate,
                  ).getTime(),
                  amount: toNumber(installment.amount, 0),
                  paidAmount: 0,
                  payments: [],
                }),
              ),
            }
          : undefined;

      const recordedAt = Date.now();

      const sale: Sale = {
        id: saleId,
        items: itemsWithCommission,
        subtotal: grossSubtotal,
        discount: totalDiscount,
        total: finalTotal,

        // Fecha/hora real de la venta.
        timestamp: selectedSaleTimestamp,

        // Cliente opcional.
        customerName: saleCustomerName.trim() || undefined,

        paymentMethod: voucherMode ? 'mixed' : paymentMethod,
        payments: getPaymentsForSale(),
        voucherRedemptions: voucherMode ? redemptions : undefined,
        issuedCreditVoucherCode: checkoutTotal < -0.009 && creditAsVoucher ? newVoucherCode('credit_note') : undefined,
        issuedCreditVoucherAmount: checkoutTotal < -0.009 && creditAsVoucher ? -checkoutTotal : undefined,
        receivable,

        checkoutReturns,
        returnCreditTotal,
        settlementTotal: checkoutTotal,
        settlementDirection:
          Math.abs(checkoutTotal) < 0.01
            ? 'none'
            : checkoutTotal > 0
              ? 'charge'
              : 'refund',
        refundMethod: checkoutTotal < -0.009 && !creditAsVoucher ? refundMethod : undefined,
        refundReceiptNumber:
          checkoutTotal < -0.009 && (refundMethod === 'debit' || refundMethod === 'card')
            ? refundReceiptNumber.trim() || undefined
            : undefined,
        operationType:
          checkoutReturns.length === 0
            ? 'sale'
            : cart.length === 0
              ? 'return_only'
              : 'sale_with_return',

        // Usuario que realizó la venta.
        userId: effectiveSaleUser.id,
        userName: effectiveSaleUser.name,

        // Usuario que cargó la operación en INVICTOS.
        recordedAt,
        recordedByUserId: currentUser.id,
        recordedByUserName: currentUser.name,
      };

      await StorageService.addSale(sale);
      let showVoucherConfirmationFirst = false;
      // Consultar el saldo real DESPUÉS de confirmar la transacción, sin estimarlo desde la pantalla.
      // Una falla en esta consulta no debe hacer repetir una venta que ya quedó registrada.
      if (sale.voucherRedemptions?.length) {
        const confirmations = await Promise.all(sale.voucherRedemptions.map(async v => {
          try {
            const refreshed = await StorageService.getVoucher(v.code);
            return refreshed ? {amount: v.amount, balance: Number(refreshed.balance), code: v.code, kind: refreshed.kind} : null;
          } catch (error) { console.warn('Venta registrada; no se pudo consultar el saldo.', error); return null; }
        }));
        const valid = confirmations.filter((v): v is NonNullable<typeof v> => v !== null);
        if (valid.length) {
          setLastVoucherPayment(valid);
          showVoucherConfirmationFirst = true;
          try { sessionStorage.setItem('invictos_last_voucher_payment', JSON.stringify(valid)); } catch {}
        }
      }
      if (sale.issuedCreditVoucherCode) {
        const issued = await StorageService.getVoucher(sale.issuedCreditVoucherCode);
        if (issued) setReceiptVoucher(issued);
      }
      setVouchers([]);
      setVoucherLimits({});
      setVoucherCode('');
      setCreditAsVoucher(false);

      // Guardamos una copia local de la venta ya registrada para ticket/factura.
      setLastSale(sale);
      // El resumen del vale debe verse ANTES que el ticket/factura de venta.
      setIsReceiptOpen(!showVoucherConfirmationFirst);

      setCart([]);
      setCheckoutReturns([]);
      setRefundMethod('cash');
      setRefundReceiptNumber('');
      setPaymentMethod('cash');
      setMixedPayments({
        cash: '',
        debit: '',
        card: '',
        transfer: '',
        account: '',
      });
      setPaymentReferences({
        debit: '',
        card: '',
      });
      setAccountCustomerName('');
      setAccountCustomerPhone('');
      setAccountCustomerEmail('');
      setAccountInstallmentCount(1);
      setAccountFirstDueDate('');
      setAccountReminderDays(0);
      setAccountInstallments([]);

      // Evita heredar una imputación anterior por error.
      setSaleUserId(currentUser.id);
      setSaleDateTime(toDateTimeLocalValue(new Date()));
      setSaleCustomerName('');

      await onSaleComplete();

      setSuccessMsg(
        checkoutReturns.length > 0
          ? 'Operación de venta/cambio/devolución registrada correctamente.'
          : 'Venta registrada correctamente.',
      );

      window.setTimeout(
        () => setSuccessMsg(''),
        3000,
      );
    } catch (error: any) {
      console.error(
        'Error procesando venta:',
        error,
      );

      setCheckoutError(
        error?.message ||
          'No se pudo registrar la venta. Intentá nuevamente.',
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const term = productSearch
      .trim()
      .toLowerCase();

    return products
      .filter((product) =>
        product.active !== false || returnedStockForProduct(product.id) > 0,
      )
      .filter((product) => {
        const matchesCategory =
          selectedCategory === 'ALL' ||
          product.category === selectedCategory;

        const initial = (product.name || '')
          .trim()
          .charAt(0)
          .toUpperCase();

        const matchesLetter =
          letterFilter === 'ALL' ||
          initial === letterFilter;

        const searchable = [
          product.name,
          product.code,
          product.shortCode,
          product.barcode,
          product.color,
          product.size,
          product.category,
          product.provider,
          product.salesNote,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        const matchesSearch =
          !term || searchable.includes(term);

        return (
          matchesCategory &&
          matchesLetter &&
          matchesSearch
        );
      })
      .sort((a, b) =>
        (a.name || '').localeCompare(
          b.name || '',
          'es',
        ),
      );
  }, [
    products,
    checkoutReturns,
    productSearch,
    letterFilter,
    selectedCategory,
  ]);

  const paymentButtonClass = (
    active: boolean,
  ) =>
    `flex items-center justify-center gap-1.5 text-xs font-semibold py-2.5 rounded-lg border transition-colors ${
      active
        ? 'bg-indigo-600 text-white border-indigo-600'
        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
    }`;

  return (
    <div className="space-y-5">
      {lastVoucherPayment && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="voucher-payment-confirmation-title"
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-green-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center gap-3 text-green-800">
              <CheckCircle size={28} aria-hidden="true" />
              <h2 id="voucher-payment-confirmation-title" className="text-xl font-bold">
                Pago con vale registrado correctamente
              </h2>
            </div>
            {lastVoucherPayment.map(confirmation => <div key={confirmation.code}>
            <p className="mt-4 text-sm text-slate-600">
              {confirmation.kind === 'credit_note' ? 'Nota de Crédito' : 'Gift Card'}
            </p>
            <div className="mt-3 space-y-3 rounded-xl bg-green-50 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-slate-700">Pago realizado</span>
                <strong className="text-lg text-slate-900">${formatMoney(confirmation.amount)}</strong>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-green-200 pt-3">
                <span className="font-semibold text-green-900">Saldo disponible</span>
                <strong className="text-2xl text-green-800">${formatMoney(confirmation.balance)}</strong>
              </div>
            </div>
            <p className="mt-4 break-all text-sm text-slate-600">
              Código: <span className="font-semibold text-slate-800">{confirmation.code}</span>
            </p></div>)}
            <button
              type="button"
              autoFocus
              className="mt-6 w-full rounded-lg bg-indigo-600 px-4 py-3 font-bold text-white hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              onClick={() => {
                setLastVoucherPayment(null);
                try { sessionStorage.removeItem('invictos_last_voucher_payment'); } catch {}
                // Ahora sí se permite ver/imprimir el comprobante habitual.
                if (lastSale) setIsReceiptOpen(true);
              }}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
      <div className="bg-white border border-indigo-200 rounded-xl p-4 space-y-3">
        <div className="flex justify-between items-center gap-3">
          <div><strong>Gift Card</strong><p className="text-xs text-slate-500">Cobrar un regalo sin entregar mercadería.</p></div>
          <button className="bg-indigo-100 text-indigo-800 px-3 py-2 rounded-lg font-semibold" onClick={() => setVoucherPanelOpen(!voucherPanelOpen)} type="button">{voucherPanelOpen ? 'Cerrar' : 'Emitir Gift Card'}</button>
        </div>
        {voucherPanelOpen && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-sm">Importe $<input className="w-full border p-2 rounded" type="number" min="1" value={giftAmount} onChange={e => setGiftAmount(e.target.value)} /></label>
          <label className="text-sm">Cómo se cobró<select className="w-full border p-2 rounded" value={giftMethod} onChange={e => setGiftMethod(e.target.value as typeof giftMethod)}><option value="cash">Efectivo</option><option value="debit">Débito</option><option value="card">Tarjeta</option><option value="transfer">Transferencia</option></select></label>
          <label className="text-sm">Quién regala<input className="w-full border p-2 rounded" value={giftGiver} onChange={e => setGiftGiver(e.target.value)} /></label>
          <label className="text-sm">Quién recibe<input className="w-full border p-2 rounded" value={giftRecipient} onChange={e => setGiftRecipient(e.target.value)} /></label>
          <label className="text-sm sm:col-span-2">Dedicatoria (opcional)<input className="w-full border p-2 rounded" value={giftDedication} onChange={e => setGiftDedication(e.target.value)} /></label>
          <button type="button" disabled={voucherBusy || Number(giftAmount) <= 0} className="bg-indigo-600 text-white px-3 py-2 rounded disabled:opacity-50 sm:col-span-2" onClick={async () => {
            setVoucherBusy(true); setVoucherError('');
            try {
              const issued = await StorageService.issueGiftCard({ amount: Number(giftAmount), giver: giftGiver, recipient: giftRecipient, dedication: giftDedication, paymentMethod: giftMethod, user: currentUser });
              setReceiptVoucher(issued); setGiftAmount(''); setGiftGiver(''); setGiftRecipient(''); setGiftDedication(''); setVoucherPanelOpen(false);
              // La emision no modifica inventario: no refrescar toda Caja aqui,
              // ya que una base sin productos desmonta POS y oculta el comprobante.
            } catch (error: any) { setVoucherError(error?.message || 'No se pudo emitir el vale.'); }
            finally { setVoucherBusy(false); }
          }}>{voucherBusy ? 'Guardando...' : 'Confirmar cobro y emitir Gift Card'}</button>
        </div>}
        {voucherError && <p className="text-red-700 text-sm">{voucherError}</p>}
      </div>

      {/* CABECERA */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <ShoppingCart size={25} />
            Venta / Cambio / Devolución
          </h2>

          <p className="text-sm text-slate-500 mt-1">
            Podés combinar productos nuevos con uno o más cambios/devoluciones en la misma operación.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2">
            <div className="text-[10px] uppercase font-semibold text-slate-400">
              Productos
            </div>
            <div className="font-bold text-slate-800">
              {cart.length + checkoutReturns.length}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2">
            <div className="text-[10px] uppercase font-semibold text-slate-400">
              Unidades
            </div>
            <div className="font-bold text-slate-800">
              {totalUnits}
            </div>
          </div>

          <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-2 min-w-[150px]">
            <div className="text-[10px] uppercase font-semibold text-indigo-500">
              {checkoutTotal >= 0 ? 'A cobrar' : 'A devolver'}
            </div>
            <div className="text-xl font-bold text-indigo-700">
              ${formatMoney(Math.abs(checkoutTotal))}
            </div>
          </div>
        </div>
      </div>

      {currentUser.role !== 'admin' && (
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="flex items-center gap-2">
            <UserRound
              size={18}
              className="text-slate-500 shrink-0"
            />

            <label className="text-sm font-bold text-slate-800 whitespace-nowrap">
              Cliente <span className="font-normal text-slate-400">(opcional)</span>
            </label>

            <input
              type="text"
              value={saleCustomerName}
              onChange={(e) => setSaleCustomerName(e.target.value)}
              placeholder="Nombre y apellido / Razón social"
              className="flex-1 min-w-0 border border-slate-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
      )}

      {currentUser.role === 'admin' && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3">
          <div className="flex items-center gap-2 mb-2">
            <UserRound
              size={18}
              className="text-indigo-600 shrink-0"
            />

            <div className="font-bold text-indigo-900">
              Datos de la venta
            </div>

            <div className="hidden lg:block text-[11px] text-indigo-600">
              · Podés atribuirla a otro vendedor o a una fecha anterior.
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-indigo-800 uppercase mb-1">
                Vendedor
              </label>

              <select
                value={saleUserId}
                onChange={(e) => {
                  setSaleUserId(e.target.value);
                  setCheckoutError('');
                }}
                className="w-full border border-indigo-200 rounded-lg px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {saleUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                    {user.role === 'admin'
                      ? ' · Administrador'
                      : ' · Vendedor'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-indigo-800 uppercase mb-1">
                Fecha y hora
              </label>

              <div className="relative">
                <CalendarClock
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-indigo-400 pointer-events-none"
                />

                <input
                  type="datetime-local"
                  value={saleDateTime}
                  max={toDateTimeLocalValue(new Date())}
                  onChange={(e) => {
                    setSaleDateTime(e.target.value);
                    setCheckoutError('');
                  }}
                  className="w-full border border-indigo-200 rounded-lg pl-9 pr-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-indigo-800 uppercase mb-1">
                Cliente <span className="font-normal normal-case text-indigo-500">(opcional)</span>
              </label>

              <input
                type="text"
                value={saleCustomerName}
                onChange={(e) => setSaleCustomerName(e.target.value)}
                placeholder="Nombre y apellido / Razón social"
                className="w-full border border-indigo-200 rounded-lg px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="mt-2 text-[11px] text-indigo-600">
            Comisión: <b>{effectiveSaleUser.name}</b>
            {' · '}
            Registro: <b>{currentUser.name}</b>
          </div>
        </div>
      )}

      {scanError && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 flex items-start gap-2">
          <AlertTriangle
            size={18}
            className="mt-0.5 shrink-0"
          />
          <div className="flex-1 text-sm">
            {scanError}
          </div>
          <button
            type="button"
            onClick={() => setScanError('')}
            className="text-red-500 hover:text-red-700"
          >
            <X size={17} />
          </button>
        </div>
      )}

      {/* TABLA PRINCIPAL DE LA VENTA */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="font-bold text-slate-800">
              Detalle de la operación
            </div>
            <div className="text-xs text-slate-500">
              Vendedor: {effectiveSaleUser.name}
              {currentUser.role === 'admin' &&
                effectiveSaleUser.id !== currentUser.id && (
                  <span className="text-indigo-600">
                    {' · '}Cargada por {currentUser.name}
                  </span>
                )}
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setIsVariantLookupOpen(true)}
              className="bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 px-3 py-2 rounded-lg flex items-center gap-2 text-sm font-semibold"
            >
              <Shirt size={18} />
              Talles / Colores
            </button>

            <button
              type="button"
              onClick={() => {
                setScanError('');
                setIsScannerOpen(true);
              }}
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2 rounded-lg flex items-center gap-2 text-sm font-semibold"
            >
              <Camera size={18} />
              Escanear
            </button>

            {(cart.length > 0 || checkoutReturns.length > 0) && (
              <button
                type="button"
                onClick={clearCart}
                className="text-red-600 hover:bg-red-50 px-3 py-2 rounded-lg text-sm font-semibold"
              >
                Vaciar operación
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[980px]">
            <thead className="bg-white border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase">
                  Producto
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase">
                  Variante
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase text-right">
                  P. unitario
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase text-center">
                  Cantidad
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase">
                  Descuento
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase text-right">
                  Total
                </th>
                <th className="w-12" />
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {cart.map((item) => {
                const discountAmount =
                  toNumber(
                    item.discountAmount,
                    0,
                  );

                return (
                  <tr
                    key={item.productId}
                    className="hover:bg-slate-50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {item.productName}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        {item.shortCode && (
                          <span className="font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                            QR {item.shortCode}
                          </span>
                        )}

                        {item.productCode && (
                          <span className="font-mono">
                            {item.productCode}
                          </span>
                        )}

                        {item.barcode && (
                          <span className="font-mono flex items-center gap-1">
                            <Barcode size={11} />
                            {item.barcode}
                          </span>
                        )}
                      </div>

                      {item.salesNote && (
                        <div className="mt-2 flex items-start gap-1.5 px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold max-w-md">
                          <Megaphone size={14} className="shrink-0 mt-0.5" />
                          <span>{item.salesNote}</span>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-sm text-slate-600">
                      {[item.color, item.size ? `T. ${item.size}` : '']
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>

                    <td className="px-4 py-3 text-right font-medium text-slate-700">
                      ${formatMoney(item.priceAtSale)}
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateQuantity(
                              item.productId,
                              -1,
                            )
                          }
                          className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-100"
                        >
                          <Minus size={14} />
                        </button>

                        <div className="w-10 text-center font-bold text-slate-800">
                          {item.quantity}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            updateQuantity(
                              item.productId,
                              1,
                            )
                          }
                          className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-100"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 min-w-[190px]">
                        <select
                          value={
                            item.discountType ||
                            'percent'
                          }
                          onChange={(e) =>
                            updateDiscountType(
                              item.productId,
                              e.target
                                .value as ItemDiscountType,
                            )
                          }
                          className="border border-slate-300 rounded-lg px-2 py-2 bg-white text-sm"
                        >
                          <option value="percent">
                            %
                          </option>
                          <option value="amount">
                            $
                          </option>
                        </select>

                        <input
                          type="number"
                          min="0"
                          max={
                            item.discountType ===
                            'percent'
                              ? 100
                              : undefined
                          }
                          value={
                            item.discountValue || ''
                          }
                          onChange={(e) =>
                            updateDiscountValue(
                              item.productId,
                              e.target.value,
                            )
                          }
                          placeholder="0"
                          className="w-24 border border-slate-300 rounded-lg px-3 py-2 text-right focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />

                        {discountAmount > 0 && (
                          <span className="text-xs font-semibold text-emerald-600 whitespace-nowrap">
                            -$
                            {formatMoney(
                              discountAmount,
                            )}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="font-bold text-indigo-700 text-base">
                        $
                        {formatMoney(
                          item.subtotal,
                        )}
                      </div>
                    </td>

                    <td className="px-2 py-3 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          removeFromCart(
                            item.productId,
                          )
                        }
                        title="Quitar producto"
                        className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <Trash size={17} />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {checkoutReturns.map((credit) => (
                <tr key={credit.id} className="bg-amber-50/70">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-amber-900 flex items-center gap-2">
                      <RotateCcw size={16} />
                      DEVUELVE · {credit.returnedItem.productName}
                    </div>
                    <div className="text-xs text-amber-700 mt-1">
                      {credit.origin === 'registered'
                        ? `Venta ${credit.originalSaleId?.slice(-8) || ''}`
                        : 'Venta anterior a INVICTOS'}
                      {credit.returnedItem.shortCode ? ` · QR ${credit.returnedItem.shortCode}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-amber-800">
                    {[credit.returnedItem.size ? `T. ${credit.returnedItem.size}` : '', credit.returnedItem.color].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-amber-800">
                    ${formatMoney(credit.returnedItem.unitAmount)}
                  </td>
                  <td className="px-4 py-3 text-center font-semibold text-amber-900">
                    {credit.returnedItem.quantity}
                  </td>
                  <td className="px-4 py-3 text-xs text-amber-700">
                    {credit.returnedItem.returnToStock ? 'Vuelve al stock' : 'No vuelve al stock'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="font-bold text-amber-800">−${formatMoney(credit.originalPaidAmount)}</div>
                    <div className="text-[11px] text-amber-600">crédito aplicado</div>
                  </td>
                  <td className="px-2 py-3 text-center">
                    <button type="button" onClick={() => removeReturnCredit(credit.id)} title="Quitar cambio/devolución" className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                      <Trash size={17} />
                    </button>
                  </td>
                </tr>
              ))}

              {/* FILA PARA AGREGAR EL SIGUIENTE PRODUCTO */}
              <tr className="bg-slate-50/70">
                <td colSpan={7} className="p-0">
                  <button
                    type="button"
                    onClick={() => {
                      setAddChoiceOpen((prev) => !prev);
                      setProductPickerOpen(false);
                    }}
                    className="w-full px-4 py-4 flex items-center justify-between gap-3 text-left hover:bg-indigo-50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center">
                        <PackagePlus size={19} />
                      </div>

                      <div>
                        <div className="font-semibold text-indigo-700">
                          + Agregar a la operación
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Elegí producto nuevo o cambio/devolución.
                        </div>
                      </div>
                    </div>

                    {addChoiceOpen ? (
                      <ChevronUp
                        size={19}
                        className="text-slate-400"
                      />
                    ) : (
                      <ChevronDown
                        size={19}
                        className="text-slate-400"
                      />
                    )}
                  </button>
                </td>
              </tr>

              {addChoiceOpen && (
                <tr>
                  <td colSpan={7} className="p-0 border-t border-indigo-100">
                    <div className="p-4 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setProductPickerOpen(true);
                          setAddChoiceOpen(false);
                        }}
                        className="rounded-xl border border-indigo-200 bg-white hover:bg-indigo-50 p-4 text-left flex items-start gap-3"
                      >
                        <div className="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0"><PackagePlus size={20} /></div>
                        <div>
                          <div className="font-bold text-indigo-800">Producto nuevo</div>
                          <div className="text-xs text-slate-500 mt-1">Agregar una compra normal al carrito.</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReturnCreditModalOpen(true);
                          setAddChoiceOpen(false);
                        }}
                        className="rounded-xl border border-amber-200 bg-white hover:bg-amber-50 p-4 text-left flex items-start gap-3"
                      >
                        <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><ArrowLeftRight size={20} /></div>
                        <div>
                          <div className="font-bold text-amber-800">Cambio / Devolución</div>
                          <div className="text-xs text-slate-500 mt-1">Agregar el producto que vuelve y descontar su valor del total.</div>
                        </div>
                      </button>
                    </div>
                  </td>
                </tr>
              )}

              {productPickerOpen && (
                <tr>
                  <td
                    colSpan={7}
                    className="p-0 border-t border-indigo-100"
                  >
                    <div className="p-4 bg-indigo-50/40 space-y-3">
                      {/* Búsqueda + categoría + cámara */}
                      <div className="flex flex-col lg:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search
                            size={18}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                          />

                          <input
                            ref={productSearchRef}
                            type="text"
                            value={productSearch}
                            onChange={(e) =>
                              setProductSearch(
                                e.target.value,
                              )
                            }
                            onKeyDown={(e) => {
                              if (
                                e.key === 'Enter'
                              ) {
                                e.preventDefault();
                                handleProductSearchEnter();
                              }
                            }}
                            placeholder="Escribí nombre o escaneá/ingresá SKU o código y presioná Enter..."
                            className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <select
                          value={selectedCategory}
                          onChange={(e) =>
                            setSelectedCategory(
                              e.target.value,
                            )
                          }
                          className="px-3 py-2.5 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="ALL">
                            Todas las categorías
                          </option>
                          {categories.map((cat) => (
                            <option
                              key={cat.id}
                              value={cat.name}
                            >
                              {cat.name}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            setScanError('');
                            setIsScannerOpen(true);
                          }}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 font-semibold"
                        >
                          <Camera size={18} />
                          Cámara
                        </button>
                      </div>

                      {/* Filtro alfabético */}
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setLetterFilter(
                              'ALL',
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold border ${
                            letterFilter === 'ALL'
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Todos
                        </button>

                        {ALPHABET.map((letter) => (
                          <button
                            key={letter}
                            type="button"
                            onClick={() =>
                              setLetterFilter(
                                letter,
                              )
                            }
                            className={`w-8 h-8 rounded-md text-xs font-semibold border ${
                              letterFilter ===
                              letter
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {letter}
                          </button>
                        ))}
                      </div>

                      {/* Lista de productos en filas */}
                      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                        <div className="max-h-[330px] overflow-y-auto">
                          <table className="w-full text-left min-w-[760px]">
                            <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                              <tr>
                                <th className="px-3 py-2 text-[11px] uppercase text-slate-500 font-semibold">
                                  Producto
                                </th>
                                <th className="px-3 py-2 text-[11px] uppercase text-slate-500 font-semibold">
                                  Variante
                                </th>
                                <th className="px-3 py-2 text-[11px] uppercase text-slate-500 font-semibold">
                                  Código
                                </th>
                                <th className="px-3 py-2 text-[11px] uppercase text-slate-500 font-semibold text-right">
                                  Precio
                                </th>
                                <th className="px-3 py-2 text-[11px] uppercase text-slate-500 font-semibold text-center">
                                  Stock
                                </th>
                              </tr>
                            </thead>

                            <tbody className="divide-y divide-slate-100">
                              {filteredProducts.map(
                                (product) => {
                                  const stock =
                                    toNumber(
                                      product.stock,
                                      0,
                                    );
                                  const availableStock =
                                    stock + returnedStockForProduct(product.id);
                                  const price =
                                    toNumber(
                                      product.price,
                                      0,
                                    );
                                  const disabled =
                                    availableStock <= 0 ||
                                    price <= 0;

                                  return (
                                    <tr
                                      key={
                                        product.id
                                      }
                                      onClick={() => {
                                        if (
                                          !disabled
                                        ) {
                                          addToCart(
                                            product,
                                          );
                                        }
                                      }}
                                      className={`${
                                        disabled
                                          ? 'bg-slate-50 opacity-55 cursor-not-allowed'
                                          : 'cursor-pointer hover:bg-indigo-50'
                                      }`}
                                    >
                                      <td className="px-3 py-2.5">
                                        <div className="font-medium text-slate-800">
                                          {
                                            product.name
                                          }
                                        </div>
                                        <div className="text-[11px] text-slate-400">
                                          {
                                            product.category
                                          }
                                        </div>

                                        {product.salesNote && (
                                          <div className="mt-1 inline-flex items-start gap-1 px-2 py-1 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-semibold">
                                            <Megaphone size={11} className="shrink-0 mt-0.5" />
                                            <span>{product.salesNote}</span>
                                          </div>
                                        )}
                                      </td>

                                      <td className="px-3 py-2.5 text-sm text-slate-600">
                                        {[
                                          product.color,
                                          product.size
                                            ? `T. ${product.size}`
                                            : '',
                                        ]
                                          .filter(
                                            Boolean,
                                          )
                                          .join(
                                            ' · ',
                                          ) ||
                                          '—'}
                                      </td>

                                      <td className="px-3 py-2.5">
                                        <div className="font-mono text-xs text-slate-600">
                                          {
                                            product.code
                                          }
                                        </div>
                                        {product.shortCode && (
                                          <div className="text-[11px] font-mono font-bold text-emerald-700">
                                            QR {product.shortCode}
                                          </div>
                                        )}

                                        {product.barcode && (
                                          <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                                            {
                                              product.barcode
                                            }
                                          </div>
                                        )}
                                      </td>

                                      <td className="px-3 py-2.5 text-right font-semibold text-slate-800">
                                        $
                                        {formatMoney(
                                          price,
                                        )}
                                      </td>

                                      <td className="px-3 py-2.5 text-center">
                                        <span
                                          className={`inline-flex px-2 py-1 rounded text-xs font-semibold ${
                                            availableStock <= 0
                                              ? 'bg-red-100 text-red-700'
                                              : availableStock <=
                                                  Number(
                                                    product.minStock ??
                                                      3,
                                                  )
                                                ? 'bg-amber-100 text-amber-700'
                                                : 'bg-emerald-100 text-emerald-700'
                                          }`}
                                        >
                                          {availableStock}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                },
                              )}

                              {filteredProducts.length ===
                                0 && (
                                <tr>
                                  <td
                                    colSpan={5}
                                    className="px-4 py-8 text-center text-slate-400"
                                  >
                                    No hay productos con ese filtro.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                        <span>
                          {filteredProducts.length}{' '}
                          producto(s) mostrado(s)
                        </span>

                        <button
                          type="button"
                          onClick={closeProductPicker}
                          className="text-slate-600 hover:text-slate-900 font-semibold"
                        >
                          Cerrar selector
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* RESUMEN + PAGO */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.15fr] gap-5">
        {/* Totales */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <h3 className="font-bold text-slate-800 mb-4">
            Resumen
          </h3>

          <div className="space-y-2">
            <div className="flex justify-between text-sm text-slate-500">
              <span>
                Subtotal de productos
              </span>
              <span>
                ${formatMoney(grossSubtotal)}
              </span>
            </div>

            <div className="flex justify-between text-sm text-emerald-600 font-medium">
              <span>Descuentos</span>
              <span>
                - ${formatMoney(totalDiscount)}
              </span>
            </div>

            {returnCreditTotal > 0 && (
              <div className="flex justify-between text-sm text-amber-700 font-semibold">
                <span>Crédito por cambios/devoluciones</span>
                <span>- ${formatMoney(returnCreditTotal)}</span>
              </div>
            )}

            <div className="flex justify-between items-end pt-3 mt-3 border-t border-slate-200">
              <div>
                <div className="text-xs uppercase font-bold text-slate-500">
                  {checkoutTotal >= 0 ? 'Total a pagar' : 'Total a devolver'}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {cart.length} producto(s) nuevos · {checkoutReturns.length} devolución(es) ·{' '}
                  {totalUnits} unidad(es) nuevas
                </div>
              </div>

              <div className="text-3xl font-bold text-indigo-700">
                ${formatMoney(Math.abs(checkoutTotal))}
              </div>
            </div>
          </div>
        </div>

        {/* Forma de pago */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
          <div>
            <h3 className="font-bold text-slate-800">
              {checkoutTotal > 0 ? 'Forma de pago' : checkoutTotal < 0 ? 'Forma de devolución' : 'Operación compensada'}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {checkoutTotal > 0
                ? 'Puede ser simple o mixta.'
                : checkoutTotal < 0
                  ? 'Indicá cómo se devuelve la diferencia al cliente.'
                  : 'El valor devuelto coincide con la mercadería nueva.'}
            </p>
          </div>

          {checkoutTotal > 0 && <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-2">
            <strong className="text-sm">Pagar con Gift Cards / Notas de Crédito</strong>
            <p className="text-xs">Agregá uno o varios vales. Elegí el medio de pago del saldo restante.</p>
            <div className="flex flex-wrap gap-2">
              <input className="border rounded px-3 py-2 flex-1" placeholder="GC-… / NC-…" value={voucherCode} onChange={e => {setVoucherCode(e.target.value); setVoucherError('');}} />
              <button type="button" disabled={voucherBusy || !voucherCode.trim()} className="bg-indigo-700 text-white rounded px-3 py-2 disabled:opacity-50" onClick={async () => {
                setVoucherBusy(true); setVoucherError('');
                try {
                  const found = await StorageService.getVoucher(voucherCode.trim());
                  if (!found || !Number.isFinite(Number(found.balance)) || Number(found.balance) <= 0) throw new Error('Vale inexistente o sin saldo.');
                  if (vouchers.some(v => normalizeVoucherCode(v.code) === normalizeVoucherCode(found.code))) throw new Error('Este vale ya está agregado.');
                  setVouchers(prev => [...prev, found]); setVoucherCode('');
                  // No presumir efectivo: exigir distribución explícita del resto.
                  if (!vouchers.length) {
                    setPaymentAndReset('mixed');
                    setMixedPayments({cash:'',debit:'',card:'',transfer:'',account:''});
                  }
                } catch (e: any) { setVoucherError(e?.message || 'Error consultando el vale.'); }
                finally {setVoucherBusy(false);}
              }}>Agregar vale</button>
            </div>
            {vouchers.map(v => <div key={v.code} className="border rounded bg-white p-2 space-y-1">
              <div className="flex justify-between gap-2"><strong>{v.kind === 'credit_note' ? 'Nota de Crédito' : 'Gift Card'} · {v.code}</strong><button type="button" className="text-red-700" onClick={() => {setVouchers(prev => prev.filter(x => x.code !== v.code)); setVoucherLimits(prev => {const next = {...prev}; delete next[v.code]; return next;});}}>Quitar</button></div>
              <div className="text-xs">Disponible: ${formatMoney(v.balance)} · Se aplica: ${formatMoney(redemptions.find(r => r.code === v.code)?.amount || 0)}</div>
              <label className="text-xs flex gap-2 items-center">Importe máximo a usar (vacío = automático)<input type="number" min="0" max={v.balance} step="0.01" className="border rounded px-2 py-1 w-28" value={voucherLimits[v.code] ?? ''} onChange={e => setVoucherLimits(prev => ({...prev, [v.code]:e.target.value}))}/></label>
            </div>)}
            {vouchers.length > 0 && <p className="font-semibold text-sm text-indigo-900">Vales aplicados: ${formatMoney(voucherApplied)} · Saldo a pagar: ${formatMoney(remainingAfterVouchers)}</p>}
            {invalidVoucherAmount && <p className="text-red-700 text-sm">El importe debe estar entre cero y el saldo disponible.</p>}
            {voucherError && <p className="text-sm text-red-700">{voucherError}</p>}
          </div>}

          {remainingAfterVouchers > 0 && (<>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setPaymentAndReset('cash')}
              className={paymentButtonClass(
                paymentMethod === 'cash',
              )}
            >
              <Banknote size={15} />
              Efectivo
            </button>

            <button
              type="button"
              onClick={() => setPaymentAndReset('debit')}
              className={paymentButtonClass(
                paymentMethod === 'debit',
              )}
            >
              <CreditCard size={15} />
              Débito
            </button>

            <button
              type="button"
              onClick={() => setPaymentAndReset('card')}
              className={paymentButtonClass(
                paymentMethod === 'card',
              )}
            >
              <CreditCard size={15} />
              Tarjeta
            </button>

            <button
              type="button"
              onClick={() =>
                setPaymentAndReset('transfer')
              }
              className={paymentButtonClass(
                paymentMethod === 'transfer',
              )}
            >
              <Landmark size={15} />
              Transfer.
            </button>

            <button
              type="button"
              onClick={() =>
                setPaymentAndReset('account')
              }
              className={paymentButtonClass(
                paymentMethod === 'account',
              )}
            >
              <CalendarClock size={15} />
              Cta. corriente
            </button>

            <button
              type="button"
              onClick={() => setPaymentAndReset('mixed')}
              className={paymentButtonClass(
                paymentMethod === 'mixed',
              )}
            >
              <WalletCards size={15} />
              Mixto
            </button>
          </div>

          {(paymentMethod === 'debit' ||
            paymentMethod === 'card') && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                N.º de comprobante (opcional)
              </label>

              <input
                type="text"
                value={
                  paymentMethod === 'debit'
                    ? paymentReferences.debit
                    : paymentReferences.card
                }
                onChange={(e) =>
                  setPaymentReferences((prev) => ({
                    ...prev,
                    [paymentMethod]: e.target.value,
                  }))
                }
                placeholder="Ej.: 001245"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              />
            </div>
          )}

          {paymentMethod === 'mixed' && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
              <div className="text-sm font-semibold text-slate-700">
                Distribuir ${formatMoney(remainingAfterVouchers)}
              </div>

              {(
                [
                  ['cash', 'Efectivo', Banknote],
                  ['debit', 'Débito', CreditCard],
                  ['card', 'Tarjeta', CreditCard],
                  ['transfer', 'Transferencia', Landmark],
                  ['account', 'Cuenta corriente', CalendarClock],
                ] as const
              ).map(([method, label, Icon]) => (
                <div
                  key={method}
                  className="border-b border-slate-200 last:border-b-0 pb-3 last:pb-0 space-y-2"
                >
                  <div className="grid grid-cols-[120px_1fr_auto] gap-2 items-center">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <Icon size={15} />
                      {label}
                    </div>

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="$ 0"
                      value={mixedPayments[method]}
                      onChange={(e) => {
                        setCheckoutError('');
                        setMixedPayments((prev) => ({
                          ...prev,
                          [method]: e.target.value,
                        }));
                      }}
                      className="min-w-0 border border-slate-300 rounded-lg px-3 py-2 text-right focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        completeRemainingWith(method)
                      }
                      className="text-[11px] font-semibold px-2 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600"
                    >
                      Resto
                    </button>
                  </div>

                  {(method === 'debit' ||
                    method === 'card') &&
                    toNumber(
                      mixedPayments[method],
                      0,
                    ) > 0 && (
                      <div className="grid grid-cols-[120px_1fr] gap-2">
                        <div />
                        <input
                          type="text"
                          value={paymentReferences[method]}
                          onChange={(e) =>
                            setPaymentReferences((prev) => ({
                              ...prev,
                              [method]: e.target.value,
                            }))
                          }
                          placeholder={`N.º comprobante ${label.toLowerCase()} (opcional)`}
                          className="min-w-0 border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                        />
                      </div>
                    )}
                </div>
              ))}

              <div className="pt-2 border-t border-slate-200">
                <div
                  className={`flex justify-between text-sm font-bold ${
                    mixedPaymentValid
                      ? 'text-emerald-600'
                      : paymentDifference > 0
                        ? 'text-amber-600'
                        : 'text-red-600'
                  }`}
                >
                  <span>
                    {mixedPaymentValid
                      ? 'Pago completo'
                      : paymentDifference > 0
                        ? 'Falta'
                        : 'Excede'}
                  </span>

                  <span>
                    {mixedPaymentValid
                      ? `Asignado $${formatMoney(
                          mixedAssigned,
                        )}`
                      : `$${formatMoney(
                          Math.abs(paymentDifference),
                        )}`}
                  </span>
                </div>
              </div>
            </div>
          )}

          {accountAmount > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-4">
              <div>
                <div className="font-bold text-amber-900 flex items-center gap-2">
                  <CalendarClock size={18} />
                  Cuenta corriente · ${formatMoney(accountAmount)}
                </div>

                <p className="text-xs text-amber-700 mt-1">
                  Esta parte de la venta queda pendiente de cobro.
                  INVICTOS avisará cuando corresponda cobrar una cuota.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Cliente *
                  </label>

                  <div className="relative">
                    <UserRound
                      size={17}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      value={accountCustomerName}
                      onChange={(e) =>
                        setAccountCustomerName(
                          e.target.value,
                        )
                      }
                      placeholder="Nombre y apellido / Razón social"
                      className="w-full border border-slate-300 rounded-lg pl-9 pr-3 py-2 bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Cuotas
                  </label>

                  <input
                    type="number"
                    min="1"
                    max="60"
                    value={accountInstallmentCount}
                    onChange={(e) =>
                      setAccountInstallmentCount(
                        Math.max(
                          1,
                          Math.min(
                            60,
                            parseInt(e.target.value, 10) || 1,
                          ),
                        ),
                      )
                    }
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Teléfono
                  </label>
                  <input
                    type="tel"
                    value={accountCustomerPhone}
                    onChange={(e) =>
                      setAccountCustomerPhone(
                        e.target.value,
                      )
                    }
                    placeholder="Opcional"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={accountCustomerEmail}
                    onChange={(e) =>
                      setAccountCustomerEmail(
                        e.target.value,
                      )
                    }
                    placeholder="Opcional"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    1.er vencimiento *
                  </label>
                  <input
                    type="date"
                    value={accountFirstDueDate}
                    onChange={(e) =>
                      setAccountFirstDueDate(
                        e.target.value,
                      )
                    }
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Avisar después del vencimiento
                </label>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="365"
                    value={accountReminderDays}
                    onChange={(e) =>
                      setAccountReminderDays(
                        Math.max(
                          0,
                          parseInt(e.target.value, 10) || 0,
                        ),
                      )
                    }
                    className="w-24 border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  />
                  <span className="text-sm text-slate-600">
                    día(s) después del vencimiento. 0 = avisar desde ese día.
                  </span>
                </div>
              </div>

              {accountInstallments.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-600 uppercase">
                    Plan de cuotas
                  </div>

                  {accountInstallments.map(
                    (installment, index) => (
                      <div
                        key={index}
                        className="grid grid-cols-[52px_1fr_1fr] gap-2 items-center"
                      >
                        <div className="text-xs font-bold text-slate-500">
                          #{index + 1}
                        </div>

                        <input
                          type="date"
                          value={installment.dueDate}
                          onChange={(e) =>
                            setAccountInstallments(
                              (prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? {
                                        ...item,
                                        dueDate:
                                          e.target
                                            .value,
                                      }
                                    : item,
                                ),
                            )
                          }
                          className="min-w-0 border border-slate-300 rounded-lg px-2 py-2 bg-white text-sm"
                        />

                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={installment.amount}
                          onChange={(e) =>
                            setAccountInstallments(
                              (prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? {
                                        ...item,
                                        amount:
                                          e.target
                                            .value,
                                      }
                                    : item,
                                ),
                            )
                          }
                          className="min-w-0 border border-slate-300 rounded-lg px-2 py-2 bg-white text-sm text-right"
                        />
                      </div>
                    ),
                  )}

                  <div
                    className={`text-sm font-bold text-right ${
                      accountInstallmentsValid
                        ? 'text-emerald-700'
                        : 'text-red-600'
                    }`}
                  >
                    Cuotas: ${formatMoney(accountInstallmentsTotal)}
                    {' / '}
                    ${formatMoney(accountAmount)}
                  </div>
                </div>
              )}
            </div>
          )}

          </>)}

          {checkoutTotal < -0.009 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
              <div className="text-sm font-bold text-amber-900">Devolver al cliente: ${formatMoney(Math.abs(checkoutTotal))}</div>
              <label className="flex gap-2 items-center font-semibold">
                <input type="checkbox" checked={creditAsVoucher} onChange={e => setCreditAsVoucher(e.target.checked)} />
                Emitir Nota de Crédito al portador en lugar de devolver dinero
              </label>
              {!creditAsVoucher && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {([
                  ['cash', 'Efectivo', Banknote],
                  ['debit', 'Débito', CreditCard],
                  ['card', 'Tarjeta', CreditCard],
                  ['transfer', 'Transfer.', Landmark],
                ] as const).map(([method, label, Icon]) => (
                  <button
                    type="button"
                    key={method}
                    onClick={() => { setRefundMethod(method); setRefundReceiptNumber(''); }}
                    className={paymentButtonClass(refundMethod === method)}
                  >
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>}
              {!creditAsVoucher && (refundMethod === 'debit' || refundMethod === 'card') && (
                <input
                  type="text"
                  value={refundReceiptNumber}
                  onChange={(e) => setRefundReceiptNumber(e.target.value)}
                  placeholder="N.º de comprobante de devolución (opcional)"
                  className="w-full border border-amber-300 rounded-lg px-3 py-2.5 bg-white"
                />
              )}
            </div>
          )}

          {Math.abs(checkoutTotal) < 0.01 && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm font-semibold">
              No hay dinero a cobrar ni devolver. El cambio queda compensado en $0.
            </div>
          )}

          {checkoutError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2.5 flex gap-2 text-sm">
              <AlertTriangle
                size={17}
                className="shrink-0 mt-0.5"
              />
              <span>{checkoutError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleCheckout}
            disabled={
              (cart.length === 0 && checkoutReturns.length === 0) ||
              isProcessing || voucherBusy || (checkoutTotal > 0 && (invalidVoucherAmount || Boolean(voucherCode.trim()))) ||
              (remainingAfterVouchers > 0 && paymentMethod === 'mixed' &&
                !mixedPaymentValid) ||
              (checkoutTotal > 0 && accountAmount > 0 &&
                !accountInstallmentsValid)
            }
            className={`w-full py-4 rounded-xl font-bold text-lg shadow-md transition-all flex items-center justify-center gap-2 ${
              (cart.length > 0 || checkoutReturns.length > 0) &&
              !isProcessing &&
              (remainingAfterVouchers <= 0 || paymentMethod !== 'mixed' ||
                mixedPaymentValid) &&
              (checkoutTotal <= 0 || accountAmount <= 0 ||
                accountInstallmentsValid)
                ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200'
                : 'bg-slate-300 text-slate-500 cursor-not-allowed'
            }`}
          >
            {isProcessing && (
              <Loader2 className="animate-spin" />
            )}

            {isProcessing
              ? 'Procesando...'
              : checkoutTotal > 0
                ? voucherMode ? `Confirmar · Vales $${formatMoney(voucherApplied)} + resto $${formatMoney(remainingAfterVouchers)}` : `Confirmar operación · Cobrar $${formatMoney(checkoutTotal)}`
                : checkoutTotal < 0
                  ? `Confirmar operación · Devolver $${formatMoney(Math.abs(checkoutTotal))}`
                  : 'Confirmar operación · Sin diferencia'}
          </button>
        </div>
      </div>

      <VoucherReceipt voucher={receiptVoucher} onClose={() => setReceiptVoucher(null)} />
      <POSReturnCreditModal
        open={returnCreditModalOpen}
        products={products}
        currentUser={currentUser}
        onClose={() => setReturnCreditModalOpen(false)}
        onAdd={addReturnCredit}
      />

      <VariantLookupModal
        open={isVariantLookupOpen}
        products={products}
        onClose={() => setIsVariantLookupOpen(false)}
        onSelectProduct={addToCart}
        closeOnSelect
      />

      <BarcodeScannerModal
        open={isScannerOpen}
        title="Escanear para agregar a la venta"
        onClose={() =>
          setIsScannerOpen(false)
        }
        onDetected={handleBarcodeDetected}
      />

      <SaleReceiptModal
        open={isReceiptOpen}
        sale={lastSale}
        onClose={() => setIsReceiptOpen(false)}
        onRequestInvoice={() => {
          // Acceso oficial de ARCA a "Comprobantes en línea".
          // Se abre en otra pestaña para mantener INVICTOS abierto.
          const arcaUrl =
            'https://auth.afip.gob.ar/contribuyente_/login.xhtml?action=SYSTEM&system=rcel';

          const arcaWindow = window.open(
            arcaUrl,
            '_blank',
            'noopener,noreferrer',
          );

          // En caso de que el navegador bloquee la nueva pestaña,
          // abrimos ARCA en la pestaña actual.
          if (!arcaWindow) {
            window.location.href = arcaUrl;
          }
        }}
      />

      {successMsg && (
        <div className="fixed top-4 right-4 bg-green-500 text-white px-5 py-3 rounded-xl shadow-lg z-50 flex items-center gap-3 animate-fade-in-up">
          <CheckCircle size={22} />
          <span className="font-semibold">
            {successMsg}
          </span>
        </div>
      )}
    </div>
  );
};

export default POS;
