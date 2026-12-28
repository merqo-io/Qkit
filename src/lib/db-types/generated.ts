export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  qkit: {
    Tables: {
      admin_audit: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          detail: Json
          id: string
          target_id: string | null
        }
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          detail?: Json
          id?: string
          target_id?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          detail?: Json
          id?: string
          target_id?: string | null
        }
        Relationships: []
      }
      admins: {
        Row: {
          created_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      booth_item_sold: {
        Row: {
          booth_id: string
          menu_item_id: string
          qty: number
        }
        Insert: {
          booth_id: string
          menu_item_id: string
          qty?: number
        }
        Update: {
          booth_id?: string
          menu_item_id?: string
          qty?: number
        }
        Relationships: [
          {
            foreignKeyName: "booth_item_sold_booth_id_fkey"
            columns: ["booth_id"]
            isOneToOne: false
            referencedRelation: "booths"
            referencedColumns: ["id"]
          },
        ]
      }
      booth_service_starts: {
        Row: {
          booth_id: string
          id: number
          started_at: string
        }
        Insert: {
          booth_id: string
          id?: never
          started_at?: string
        }
        Update: {
          booth_id?: string
          id?: never
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booth_service_starts_booth_id_fkey"
            columns: ["booth_id"]
            isOneToOne: false
            referencedRelation: "booths"
            referencedColumns: ["id"]
          },
        ]
      }
      booths: {
        Row: {
          arrival_confirm_method: string
          cap_reset_at: string | null
          created_at: string
          daily_cup_cap: number | null
          hours: Json | null
          id: string
          image_url: string | null
          is_active: boolean
          max_items_per_order: number | null
          menu_categories: Json
          menu_items: Json
          menu_revision: number
          modifier_groups: Json
          name: string
          order_seq: number
          paykit_booking_id: string | null
          payment: Json | null
          pickup_scan_enabled: boolean
          print_enabled: boolean
          printkit_location_id: string | null
          requires_arrival_confirm: boolean
          short_code: string
          social_links: Json | null
          vendor_id: string
          walkup_default: boolean
        }
        Insert: {
          arrival_confirm_method?: string
          cap_reset_at?: string | null
          created_at?: string
          daily_cup_cap?: number | null
          hours?: Json | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          max_items_per_order?: number | null
          menu_categories?: Json
          menu_items?: Json
          menu_revision?: number
          modifier_groups?: Json
          name: string
          order_seq?: number
          paykit_booking_id?: string | null
          payment?: Json | null
          pickup_scan_enabled?: boolean
          print_enabled?: boolean
          printkit_location_id?: string | null
          requires_arrival_confirm?: boolean
          short_code?: string
          social_links?: Json | null
          vendor_id: string
          walkup_default?: boolean
        }
        Update: {
          arrival_confirm_method?: string
          cap_reset_at?: string | null
          created_at?: string
          daily_cup_cap?: number | null
          hours?: Json | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          max_items_per_order?: number | null
          menu_categories?: Json
          menu_items?: Json
          menu_revision?: number
          modifier_groups?: Json
          name?: string
          order_seq?: number
          paykit_booking_id?: string | null
          payment?: Json | null
          pickup_scan_enabled?: boolean
          print_enabled?: boolean
          printkit_location_id?: string | null
          requires_arrival_confirm?: boolean
          short_code?: string
          social_links?: Json | null
          vendor_id?: string
          walkup_default?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "booths_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      cart_holds: {
        Row: {
          booth_id: string
          expires_at: string
          items: Json
          qty: number
          session_id: string
        }
        Insert: {
          booth_id: string
          expires_at: string
          items: Json
          qty: number
          session_id: string
        }
        Update: {
          booth_id?: string
          expires_at?: string
          items?: Json
          qty?: number
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_holds_booth_id_fkey"
            columns: ["booth_id"]
            isOneToOne: false
            referencedRelation: "booths"
            referencedColumns: ["id"]
          },
        ]
      }
      discount_codes: {
        Row: {
          active: boolean
          booth_id: string | null
          code: string
          created_at: string
          expires_at: string | null
          id: string
          item_id: string | null
          kind: string
          max_uses: number | null
          source_ref: string | null
          uses: number
          value: number | null
          vendor_id: string
        }
        Insert: {
          active?: boolean
          booth_id?: string | null
          code: string
          created_at?: string
          expires_at?: string | null
          id?: string
          item_id?: string | null
          kind: string
          max_uses?: number | null
          source_ref?: string | null
          uses?: number
          value?: number | null
          vendor_id?: string
        }
        Update: {
          active?: boolean
          booth_id?: string | null
          code?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          item_id?: string | null
          kind?: string
          max_uses?: number | null
          source_ref?: string | null
          uses?: number
          value?: number | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "discount_codes_booth_id_fkey"
            columns: ["booth_id"]
            isOneToOne: false
            referencedRelation: "booths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discount_codes_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          created_at: string
          id: string
          metadata: Json
          type: string
          vendor_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          metadata?: Json
          type: string
          vendor_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          metadata?: Json
          type?: string
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "events_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          booth_id: string | null
          created_at: string
          id: string
          message: string | null
          order_number: string | null
          rating: number | null
          source: string
          vendor_id: string | null
        }
        Insert: {
          booth_id?: string | null
          created_at?: string
          id?: string
          message?: string | null
          order_number?: string | null
          rating?: number | null
          source: string
          vendor_id?: string | null
        }
        Update: {
          booth_id?: string | null
          created_at?: string
          id?: string
          message?: string | null
          order_number?: string | null
          rating?: number | null
          source?: string
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feedback_booth_id_fkey"
            columns: ["booth_id"]
            isOneToOne: false
            referencedRelation: "booths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      help_feedback: {
        Row: {
          article_slug: string
          comment: string | null
          created_at: string
          helpful: boolean
          id: string
          updated_at: string
          vendor_id: string
        }
        Insert: {
          article_slug: string
          comment?: string | null
          created_at?: string
          helpful: boolean
          id?: string
          updated_at?: string
          vendor_id?: string
        }
        Update: {
          article_slug?: string
          comment?: string | null
          created_at?: string
          helpful?: boolean
          id?: string
          updated_at?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "help_feedback_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      job_heartbeats: {
        Row: {
          job: string
          last_ok_at: string
        }
        Insert: {
          job: string
          last_ok_at: string
        }
        Update: {
          job?: string
          last_ok_at?: string
        }
        Relationships: []
      }
      legal_check_state: {
        Row: {
          checked_at: string
          email: string
          is_current: boolean
        }
        Insert: {
          checked_at?: string
          email: string
          is_current: boolean
        }
        Update: {
          checked_at?: string
          email?: string
          is_current?: boolean
        }
        Relationships: []
      }
      ops_events: {
        Row: {
          code: string
          created_at: string
          id: number
          kind: string
          ref: string
          vendor_id: string
        }
        Insert: {
          code: string
          created_at?: string
          id?: never
          kind: string
          ref: string
          vendor_id: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: never
          kind?: string
          ref?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ops_events_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      order_push_subscriptions: {
        Row: {
          auth: string
          body: string
          created_at: string
          endpoint: string
          id: string
          order_id: string
          p256dh: string
          tag: string
          title: string
          url: string
        }
        Insert: {
          auth: string
          body: string
          created_at?: string
          endpoint: string
          id?: string
          order_id: string
          p256dh: string
          tag: string
          title: string
          url: string
        }
        Update: {
          auth?: string
          body?: string
          created_at?: string
          endpoint?: string
          id?: string
          order_id?: string
          p256dh?: string
          tag?: string
          title?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_push_subscriptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_ready_notifications: {
        Row: {
          booth_id: string
          delivered_at: string | null
          first_tapped_at: string | null
          order_id: string
          sent_at: string
          tap_count: number
          vendor_id: string
        }
        Insert: {
          booth_id: string
          delivered_at?: string | null
          first_tapped_at?: string | null
          order_id: string
          sent_at?: string
          tap_count?: number
          vendor_id: string
        }
        Update: {
          booth_id?: string
          delivered_at?: string | null
          first_tapped_at?: string | null
          order_id?: string
          sent_at?: string
          tap_count?: number
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_ready_notifications_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_status_events: {
        Row: {
          actor: string | null
          created_at: string
          from_status: string | null
          id: string
          order_id: string
          to_status: string
        }
        Insert: {
          actor?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          order_id: string
          to_status: string
        }
        Update: {
          actor?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          order_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_status_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          access_token: string
          arrived_at: string | null
          auto_completed: boolean
          booth_id: string
          cancel_reason: string | null
          completed_at: string | null
          created_at: string
          customer_name: string
          discount_cents: number
          discount_code: string | null
          discount_code_id: string | null
          discount_label: string | null
          id: string
          idempotency_key: string | null
          is_test: boolean
          items: Json
          order_number: string | null
          paid_at: string | null
          pay_code: string | null
          payment_method_kind: string | null
          payment_status: Database["qkit"]["Enums"]["payment_status"]
          print_status: Database["qkit"]["Enums"]["print_status"]
          print_status_updated_at: string | null
          priority_bumped_at: string | null
          ready_at: string | null
          source: string
          status: Database["qkit"]["Enums"]["order_status"]
          total_cents: number
          updated_at: string
        }
        Insert: {
          access_token?: string
          arrived_at?: string | null
          auto_completed?: boolean
          booth_id: string
          cancel_reason?: string | null
          completed_at?: string | null
          created_at?: string
          customer_name: string
          discount_cents?: number
          discount_code?: string | null
          discount_code_id?: string | null
          discount_label?: string | null
          id?: string
          idempotency_key?: string | null
          is_test?: boolean
          items: Json
          order_number?: string | null
          paid_at?: string | null
          pay_code?: string | null
          payment_method_kind?: string | null
          payment_status?: Database["qkit"]["Enums"]["payment_status"]
          print_status?: Database["qkit"]["Enums"]["print_status"]
          print_status_updated_at?: string | null
          priority_bumped_at?: string | null
          ready_at?: string | null
          source?: string
          status?: Database["qkit"]["Enums"]["order_status"]
          total_cents: number
          updated_at?: string
        }
        Update: {
          access_token?: string
          arrived_at?: string | null
          auto_completed?: boolean
          booth_id?: string
          cancel_reason?: string | null
          completed_at?: string | null
          created_at?: string
          customer_name?: string
          discount_cents?: number
          discount_code?: string | null
          discount_code_id?: string | null
          discount_label?: string | null
          id?: string
          idempotency_key?: string | null
          is_test?: boolean
          items?: Json
          order_number?: string | null
          paid_at?: string | null
          pay_code?: string | null
          payment_method_kind?: string | null
          payment_status?: Database["qkit"]["Enums"]["payment_status"]
          print_status?: Database["qkit"]["Enums"]["print_status"]
          print_status_updated_at?: string | null
          priority_bumped_at?: string | null
          ready_at?: string | null
          source?: string
          status?: Database["qkit"]["Enums"]["order_status"]
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_booth_id_fkey"
            columns: ["booth_id"]
            isOneToOne: false
            referencedRelation: "booths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_discount_code_id_fkey"
            columns: ["discount_code_id"]
            isOneToOne: false
            referencedRelation: "discount_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_settings: {
        Row: {
          banner_enabled: boolean
          banner_message: string
          id: number
          updated_at: string
        }
        Insert: {
          banner_enabled?: boolean
          banner_message?: string
          id?: number
          updated_at?: string
        }
        Update: {
          banner_enabled?: boolean
          banner_message?: string
          id?: number
          updated_at?: string
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      vendor_entitlements: {
        Row: {
          event_pass_ends_at: string | null
          event_pass_starts_at: string | null
          founder: boolean
          issued_at: string
          stats_window: string
          tier: string
          updated_at: string
          valid_until: string | null
          vendor_id: string
        }
        Insert: {
          event_pass_ends_at?: string | null
          event_pass_starts_at?: string | null
          founder?: boolean
          issued_at: string
          stats_window: string
          tier: string
          updated_at?: string
          valid_until?: string | null
          vendor_id: string
        }
        Update: {
          event_pass_ends_at?: string | null
          event_pass_starts_at?: string | null
          founder?: boolean
          issued_at?: string
          stats_window?: string
          tier?: string
          updated_at?: string
          valid_until?: string | null
          vendor_id?: string
        }
        Relationships: []
      }
      vendors: {
        Row: {
          board_settings: Json
          card_theme: string
          created_at: string
          id: string
          showcase_on_landing: boolean
          tours_seen: Json
        }
        Insert: {
          board_settings?: Json
          card_theme?: string
          created_at?: string
          id: string
          showcase_on_landing?: boolean
          tours_seen?: Json
        }
        Update: {
          board_settings?: Json
          card_theme?: string
          created_at?: string
          id?: string
          showcase_on_landing?: boolean
          tours_seen?: Json
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_schema_probe: { Args: never; Returns: Json }
      apply_order_stock_delta: {
        Args: { p_booth_id: string; p_items: Json; p_sign: number }
        Returns: undefined
      }
      apply_vendor_entitlement: {
        Args: {
          p_event_pass_ends_at: string
          p_event_pass_starts_at: string
          p_founder: boolean
          p_issued_at: string
          p_stats_window: string
          p_tier: string
          p_valid_until: string
          p_vendor: string
        }
        Returns: boolean
      }
      assign_order_number: { Args: { p_order_id: string }; Returns: string }
      backfill_modifier_groups: { Args: never; Returns: undefined }
      booth_availability: {
        Args: { p_booth_id: string; p_session: string }
        Returns: Json
      }
      booth_cups_left: { Args: { p_booth_id: string }; Returns: number }
      booth_cups_today: { Args: { p_booth_id: string }; Returns: number }
      booth_first_order_numbers: {
        Args: {
          p_booth_ids: string[]
          p_day_start: string
          p_service_starts: Json
        }
        Returns: Json
      }
      booth_limit_excluded_ids: { Args: { p_menu: Json }; Returns: string[] }
      booth_open: { Args: { p_hours: Json; p_now: string }; Returns: boolean }
      booth_pro_gates_active: { Args: { p_booth_id: string }; Returns: boolean }
      booth_remaining_stock: { Args: { p_booth_id: string }; Returns: Json }
      booth_servable: { Args: { p_booth_id: string }; Returns: boolean }
      can_create_booth: { Args: { p_vendor: string }; Returns: boolean }
      can_create_discount_codes: { Args: never; Returns: boolean }
      check_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      customer_order_status: {
        Args: {
          p_active_since: string
          p_booth_id: string
          p_include_estimate: boolean
          p_order_number: string
          p_token: string
        }
        Returns: Json
      }
      gen_short_code: { Args: never; Returns: string }
      get_booth_for_order: { Args: { p_short_code: string }; Returns: Json }
      get_showcase_vendors: {
        Args: never
        Returns: {
          logo_url: string
          name: string
        }[]
      }
      help_feedback_counts: {
        Args: never
        Returns: {
          article_slug: string
          helpful: number
          not_helpful: number
        }[]
      }
      hold_cart: {
        Args: { p_booth_id: string; p_items: Json; p_session: string }
        Returns: Json
      }
      is_admin: { Args: { p_uid: string }; Returns: boolean }
      issue_reward_code: {
        Args: {
          p_booth?: string
          p_expires_at?: string
          p_item_id?: string
          p_kind: string
          p_source_ref?: string
          p_value: number
          p_vendor: string
        }
        Returns: string
      }
      next_order_number: { Args: { p_booth_id: string }; Returns: string }
      order_item_quantities: {
        Args: { p_items: Json }
        Returns: {
          menu_item_id: string
          qty: number
        }[]
      }
      patch_board_settings: { Args: { p_patch: Json }; Returns: Json }
      place_order: {
        Args: {
          p_customer_name: string
          p_customer_phone?: string
          p_discount_code?: string
          p_idempotency_key: string
          p_items: Json
          p_short_code: string
        }
        Returns: Json
      }
      place_walkup_order: {
        Args: {
          p_booth_id: string
          p_customer_name: string
          p_customer_phone?: string
          p_discount_code?: string
          p_idempotency_key?: string
          p_is_test?: boolean
          p_items: Json
          p_paid?: boolean
        }
        Returns: Json
      }
      preview_discount: {
        Args: {
          p_code: string
          p_lines?: Json
          p_short_code: string
          p_subtotal_cents: number
        }
        Returns: Json
      }
      purge_cron_run_history: { Args: never; Returns: number }
      purge_ops_events: { Args: never; Returns: undefined }
      purge_order_idempotency_keys: { Args: never; Returns: number }
      rate_limit_reached: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      regenerate_short_code: { Args: { p_booth_id: string }; Returns: number }
      request_payment_check: { Args: never; Returns: undefined }
      resolve_discount: {
        Args: {
          p_booth: string
          p_code: string
          p_lines: Json
          p_subtotal_cents: number
          p_vendor: string
        }
        Returns: Json
      }
      start_new_service: { Args: { p_booth_id: string }; Returns: boolean }
      submit_feedback: {
        Args: {
          p_access_token?: string
          p_booth_id?: string
          p_message?: string
          p_nps?: number
          p_order_number?: string
          p_rating?: number
          p_source: string
        }
        Returns: undefined
      }
      sweep_stale_orders: { Args: never; Returns: undefined }
      validate_order_options: {
        Args: { p_menu_item: Json; p_options: Json }
        Returns: undefined
      }
      vendor_cups_between: {
        Args: { p_from: string; p_to: string; p_vendor_id: string }
        Returns: number
      }
      vendor_effective_tier: { Args: { p_vendor: string }; Returns: string }
      vendor_entitled: { Args: { p_vendor: string }; Returns: boolean }
      vendor_has_free_caps: { Args: { p_vendor: string }; Returns: boolean }
      vendor_pass_running: { Args: { p_vendor: string }; Returns: boolean }
    }
    Enums: {
      order_status:
        | "pending"
        | "confirmed"
        | "preparing"
        | "ready"
        | "completed"
        | "cancelled"
      payment_status: "not_required" | "pending" | "claimed" | "confirmed"
      print_status: "not_required" | "queued" | "sent" | "printed" | "failed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  qkit: {
    Enums: {
      order_status: [
        "pending",
        "confirmed",
        "preparing",
        "ready",
        "completed",
        "cancelled",
      ],
      payment_status: ["not_required", "pending", "claimed", "confirmed"],
      print_status: ["not_required", "queued", "sent", "printed", "failed"],
    },
  },
} as const

