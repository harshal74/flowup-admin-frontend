import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";

import API from "../lib/api";
import type { Restaurant } from "../types";

interface RestaurantContextType {
  restaurant: Restaurant | null;
  isLoading: boolean;

  updateRestaurant: (
    data: Partial<Restaurant>
  ) => Promise<{
    success: boolean;
    error?: string;
  }>;

  /** Partial update — saves only the supplied fields, does NOT refetch or reset form state. */
  updateSettingsPartial: (
    data: Record<string, unknown>
  ) => Promise<{ success: boolean; error?: string }>;

  toggleOpen: () => Promise<void>;
  toggleFeedback: () => Promise<void>;
  toggleWhatsapp: () => Promise<void>;
  toggleOnlineDelivery: () => Promise<void>;

  refreshRestaurant: () => Promise<void>;
}

const RestaurantContext =
  createContext<
    RestaurantContextType | undefined
  >(undefined);

export function RestaurantProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [restaurant, setRestaurant] =
    useState<Restaurant | null>(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const fetchRestaurant =
    useCallback(async () => {
      try {
        setIsLoading(true);

        const response =
          await API.get("/settings");

        const data = response.data.data;
        setRestaurant(data);

        // Update browser tab title and favicon from restaurant settings
        if (data?.restaurantName) {
          document.title = `${data.restaurantName} — Admin`;
        }
        if (data?.restaurantLogo) {
          const link: HTMLLinkElement =
            document.querySelector("link[rel~='icon']") || document.createElement('link');
          link.rel = 'icon';
          link.href = data.restaurantLogo;
          document.head.appendChild(link);
        }
      } catch (error) {
        console.error(
          "Error fetching settings:",
          error
        );
      } finally {
        setIsLoading(false);
      }
    }, []);

  useEffect(() => {
    fetchRestaurant();
  }, [fetchRestaurant]);

  // ── Auto-hours polling ────────────────────────────────────────
  // When autoHoursEnabled is ON, the backend cron flips shopOpen every ~60s.
  // Check every 10 seconds. If autoHoursEnabled is currently OFF, the interval
  // runs but does nothing — cheap and avoids interval restart issues.
  const restaurantRef = useRef<any>(null);
  restaurantRef.current = restaurant;

  useEffect(() => {
    const poll = setInterval(async () => {
      // Only poll when auto-hours is active
      if (!(restaurantRef.current as any)?.autoHoursEnabled) return;
      try {
        const res = await API.get("/settings");
        const data = res.data.data;
        // Only update shopOpen — do not replace the whole restaurant object
        // so the Settings page autosave form state is not disrupted.
        setRestaurant(prev =>
          prev && prev.shopOpen !== data.shopOpen
            ? { ...prev, shopOpen: data.shopOpen }
            : prev
        );
      } catch { /* silent — polling failure must not disrupt UI */ }
    }, 10000);

    return () => clearInterval(poll);
  // Empty deps: set up once on mount, never restart.
  // restaurantRef always has the latest value without re-creating the interval.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateRestaurant =
    async (
      data: Partial<Restaurant>
    ): Promise<{
      success: boolean;
      error?: string;
    }> => {
      try {
        await API.put(
          "/settings",
          data
        );

        await fetchRestaurant();

        return {
          success: true,
        };
      } catch (error: any) {
        return {
          success: false,
          error:
            error?.response?.data
              ?.message ||
            "Failed to update settings",
        };
      }
    };

  /**
   * Partial settings update — sends only the supplied fields to PUT /settings.
   * Does NOT call fetchRestaurant() so the Settings page form state is preserved.
   * Use this for autosave. Use updateRestaurant() when a full reload is needed.
   */
  const updateSettingsPartial = async (
    data: Record<string, unknown>
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      await API.put("/settings", data);
      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        error: error?.response?.data?.message || "Failed to save settings",
      };
    }
  };

  const toggleOpen = async () => {
    try {
      if (restaurant?.shopOpen) {
        await API.patch("/settings/close");
      } else {
        await API.patch("/settings/open");
      }
      await fetchRestaurant();
    } catch (error: any) {
      // BUG G FIX: surface error so caller can show toast
      console.error("toggleOpen error:", error);
      throw error;
    }
  };

  const toggleFeedback = async () => {
    try {
      await API.patch("/settings/feedback");
      await fetchRestaurant();
    } catch (error: any) {
      console.error("toggleFeedback error:", error);
      throw error;
    }
  };

  const toggleWhatsapp = async () => {
    try {
      await API.patch("/settings/whatsapp");
      await fetchRestaurant();
    } catch (error: any) {
      console.error("toggleWhatsapp error:", error);
      throw error;
    }
  };

  const toggleOnlineDelivery = async () => {
    try {
      await API.patch("/settings/online-delivery");
      await fetchRestaurant();
    } catch (error: any) {
      console.error("toggleOnlineDelivery error:", error);
      throw error;
    }
  };

  return (
    <RestaurantContext.Provider
      value={{
        restaurant,
        isLoading,
        updateRestaurant,
        updateSettingsPartial,
        toggleOpen,
        toggleFeedback,
        toggleWhatsapp,
        toggleOnlineDelivery,
        refreshRestaurant:
          fetchRestaurant,
      }}
    >
      {children}
    </RestaurantContext.Provider>
  );
}

export function useRestaurant() {
  const context =
    useContext(
      RestaurantContext
    );

  if (!context) {
    throw new Error(
      "useRestaurant must be used within a RestaurantProvider"
    );
  }

  return context;
}