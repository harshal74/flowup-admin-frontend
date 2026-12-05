export interface Restaurant {
  restaurantId: string;
  restaurantSlug?: string;

  restaurantName: string;
  restaurantLogo?: string;
  restaurantDescription?: string;

  whatsappNumber?: string;
  contactNumber?: string;
  email?: string;
  address?: string;

  shopOpen: boolean;

  feedbackEnabled: boolean;
  whatsappNotificationsEnabled: boolean;

  deliveryCharge: number;
  minimumOrderAmount: number;
  averagePreparationTime: number;

  openingTime: string;
  closingTime: string;

  currency: string;
  /** ISO 3166-1 alpha-2 country (e.g. "IN", "US"). Used for WhatsApp phone normalization. */
  countryCode?: string;
  upiId?: string;

  /** Dynamic table configuration */
  totalTables?: number;

  /** When false, Delivery orders are disabled — only Take Away and Dine In are available */
  onlineDeliveryEnabled?: boolean;
  /** Automatically flip shopOpen at openingTime / closingTime */
  autoHoursEnabled?: boolean;
  /** Delivery radius in km (0 = no limit) */
  deliveryRadiusKm?: number;
  deliveryLatitude?: number | null;
  deliveryLongitude?: number | null;

  createdAt?: string;
  updatedAt?: string;
}

export interface AdminUser {
  _id?: string;

  name: string;
  email: string;

  role?: string;

  restaurantId: string;

  createdAt?: string;
  updatedAt?: string;
}

export interface Category {
  _id: string;

  restaurantId: string;

  name: string;
  description?: string;
  image?: string;

  displayOrder: number;

  isActive: boolean;

  createdAt: string;
  updatedAt: string;
}

export interface MenuItem {
  _id: string;

  restaurantId: string;

  categoryId?: string;

  name: string;
  description?: string;

  image?: string;

  price: number;
  discountedPrice?: number;

  isVeg: boolean;
  isAvailable: boolean;
  isRecommended: boolean;

  /** Structured add-ons managed by the admin */
  modifiers?: { _id: string; name: string; price: number; isAvailable: boolean }[];

  createdAt: string;
  updatedAt: string;

  category?: Category;
}

export interface Customer {
  _id: string;

  restaurantId: string;

  name: string;

  mobile: string;

  address?: string;

  isBlocked: boolean;

  totalOrders: number;
  totalSpent: number;

  lastOrderAt?: string;

  /** Distinct order types this customer has used — populated by backend aggregation */
  orderTypes?: ('DINE_IN' | 'DELIVERY' | 'TAKE_AWAY')[];

  createdAt: string;
  updatedAt?: string;
}

export type OrderStatus =
  | "PENDING"
  | "ACCEPTED"
  | "PREPARING"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";

export type OrderType =
  | "DINE_IN"
  | "DELIVERY"
  | "TAKE_AWAY";

export interface OrderItem {
  menuId: string;

  name: string;

  image?: string;

  price: number;

  quantity: number;

  subtotal: number;

  itemNote?: string;
}

export interface Order {
  _id: string;

  restaurantId: string;

  orderNumber: string;

  customerId?: Customer;

  orderType: OrderType;

  tableNumber?: number;

  items: OrderItem[];

  totalItems: number;

  subtotalAmount: number;

  deliveryCharge?: number;

  taxAmount?: number;

  discountAmount?: number;

  totalAmount: number;

  note?: string;

  address?: string;

  billId?: string | null;

  status: OrderStatus;

  paymentStatus?: string;

  estimatedTime?: number;

  feedbackSubmitted?: boolean;

  acceptedAt?: string;

  seatedAt?: string;    // when the first dine-in order at a table was accepted

  completedAt?: string;

  rejectedAt?: string;

  rejectionReason?: string;

  cancellationReason?: string;

  createdAt: string;
  updatedAt: string;
}

export interface Notification {
  id: string;

  title: string;

  message: string;

  type?: string;

  isRead?: boolean;

  createdAt?: string;
}

export interface DashboardStats {
  totalOrders: number;

  totalRevenue: number;

  totalCustomers: number;

  pendingOrders: number;
}