export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      cams_investors: {
        Row: {
          confirmation_text: string;
          created_at: string;
          email: string;
          gmail_app_password_secret_id: string;
          gmail_email: string | null;
          id: string;
          owner_id: string;
          pan_secret_id: string | null;
          pdf_password_secret_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          confirmation_text: string;
          created_at?: string;
          email: string;
          gmail_app_password_secret_id: string;
          gmail_email?: string | null;
          id?: string;
          owner_id: string;
          pan_secret_id?: string | null;
          pdf_password_secret_id: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          confirmation_text?: string;
          created_at?: string;
          email?: string;
          gmail_app_password_secret_id?: string;
          gmail_email?: string | null;
          id?: string;
          owner_id?: string;
          pan_secret_id?: string | null;
          pdf_password_secret_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'cams_investors_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: true;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      cams_syncs: {
        Row: {
          created_at: string;
          from_date: string;
          id: string;
          message: string | null;
          method: string;
          owner_id: string;
          portfolio_id: string;
          preview: Json | null;
          request_id: string;
          requested_at: string | null;
          runner: string;
          started_at: string;
          status: string;
          to_date: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          from_date: string;
          id?: string;
          message?: string | null;
          method?: string;
          owner_id: string;
          portfolio_id: string;
          preview?: Json | null;
          request_id?: string;
          requested_at?: string | null;
          runner?: string;
          started_at?: string;
          status?: string;
          to_date: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          from_date?: string;
          id?: string;
          message?: string | null;
          method?: string;
          owner_id?: string;
          portfolio_id?: string;
          preview?: Json | null;
          request_id?: string;
          requested_at?: string | null;
          runner?: string;
          started_at?: string;
          status?: string;
          to_date?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'cams_syncs_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: true;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      card_bills: {
        Row: {
          amount: number | null;
          card_id: string;
          created_at: string;
          due_date: string;
          id: string;
          notes: string | null;
          owner_id: string;
          paid_amount: number;
          paid_on: string | null;
          statement_month: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount?: number | null;
          card_id: string;
          created_at?: string;
          due_date: string;
          id?: string;
          notes?: string | null;
          owner_id?: string;
          paid_amount?: number;
          paid_on?: string | null;
          statement_month: string;
          updated_at?: string;
        };
        Update: {
          amount?: number | null;
          card_id?: string;
          created_at?: string;
          due_date?: string;
          id?: string;
          notes?: string | null;
          owner_id?: string;
          paid_amount?: number;
          paid_on?: string | null;
          statement_month?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'card_bills_card_id_fkey';
            columns: ['card_id'];
            isOneToOne: false;
            referencedRelation: 'credit_cards';
            referencedColumns: ['id'];
          },
        ];
      };
      credit_cards: {
        Row: {
          bank: string | null;
          bill_day: number | null;
          created_at: string;
          due_day: number | null;
          id: string;
          is_active: boolean;
          name: string;
          owner_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bank?: string | null;
          bill_day?: number | null;
          created_at?: string;
          due_day?: number | null;
          id?: string;
          is_active?: boolean;
          name: string;
          owner_id?: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          bank?: string | null;
          bill_day?: number | null;
          created_at?: string;
          due_day?: number | null;
          id?: string;
          is_active?: boolean;
          name?: string;
          owner_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'credit_cards_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      dividends: {
        Row: {
          amount_inr: number;
          amount_inr_after_tax: number | null;
          amount_usd: number | null;
          amount_usd_after_tax: number | null;
          created_at: string;
          exchange_rate: number | null;
          id: string;
          market: string;
          owner_id: string;
          paid_on: string;
          portfolio_id: string;
          symbol: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_inr: number;
          amount_inr_after_tax?: number | null;
          amount_usd?: number | null;
          amount_usd_after_tax?: number | null;
          created_at?: string;
          exchange_rate?: number | null;
          id?: string;
          market: string;
          owner_id?: string;
          paid_on: string;
          portfolio_id: string;
          symbol: string;
          updated_at?: string;
        };
        Update: {
          amount_inr?: number;
          amount_inr_after_tax?: number | null;
          amount_usd?: number | null;
          amount_usd_after_tax?: number | null;
          created_at?: string;
          exchange_rate?: number | null;
          id?: string;
          market?: string;
          owner_id?: string;
          paid_on?: string;
          portfolio_id?: string;
          symbol?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dividends_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      equity_events: {
        Row: {
          allotted_on: string | null;
          currency: string | null;
          fees: number;
          fmv: number | null;
          fx: number | null;
          grant_id: string;
          id: string;
          kind: string;
          occurred_on: string;
          owner_id: string;
          perquisite_inr: number | null;
          portfolio_id: string;
          purchase_price: number | null;
          quantity: number;
          schedule_id: string | null;
          tax_paid_inr: number | null;
          tax_rate: number | null;
          tax_units: number;
        };
        ComputedFields: never;
        Insert: {
          allotted_on?: string | null;
          currency?: string | null;
          fees?: number;
          fmv?: number | null;
          fx?: number | null;
          grant_id: string;
          id?: string;
          kind: string;
          occurred_on: string;
          owner_id?: string;
          perquisite_inr?: number | null;
          portfolio_id: string;
          purchase_price?: number | null;
          quantity: number;
          schedule_id?: string | null;
          tax_paid_inr?: number | null;
          tax_rate?: number | null;
          tax_units?: number;
        };
        Update: {
          allotted_on?: string | null;
          currency?: string | null;
          fees?: number;
          fmv?: number | null;
          fx?: number | null;
          grant_id?: string;
          id?: string;
          kind?: string;
          occurred_on?: string;
          owner_id?: string;
          perquisite_inr?: number | null;
          portfolio_id?: string;
          purchase_price?: number | null;
          quantity?: number;
          schedule_id?: string | null;
          tax_paid_inr?: number | null;
          tax_rate?: number | null;
          tax_units?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'equity_events_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'equity_events_owner_id_portfolio_id_grant_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'grant_id'];
            isOneToOne: false;
            referencedRelation: 'equity_grants';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_events_owner_id_portfolio_id_grant_id_schedule_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'grant_id', 'schedule_id'];
            isOneToOne: false;
            referencedRelation: 'equity_schedule';
            referencedColumns: ['owner_id', 'portfolio_id', 'grant_id', 'id'];
          },
        ];
      };
      equity_grants: {
        Row: {
          expires_on: string | null;
          grant_price: number | null;
          granted_on: string;
          id: string;
          kind: string;
          label: string;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          security_id: string;
        };
        ComputedFields: never;
        Insert: {
          expires_on?: string | null;
          grant_price?: number | null;
          granted_on: string;
          id?: string;
          kind: string;
          label: string;
          owner_id?: string;
          portfolio_id: string;
          quantity: number;
          security_id: string;
        };
        Update: {
          expires_on?: string | null;
          grant_price?: number | null;
          granted_on?: string;
          id?: string;
          kind?: string;
          label?: string;
          owner_id?: string;
          portfolio_id?: string;
          quantity?: number;
          security_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'equity_grants_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'equity_grants_owner_id_security_id_fkey';
            columns: ['owner_id', 'security_id'];
            isOneToOne: false;
            referencedRelation: 'equity_securities';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      equity_sale_lots: {
        Row: {
          espp_purchase_id: string | null;
          event_id: string | null;
          exercise_deduction: number;
          id: string;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          sale_id: string;
          tax_deduction: number;
        };
        ComputedFields: never;
        Insert: {
          espp_purchase_id?: string | null;
          event_id?: string | null;
          exercise_deduction?: number;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          quantity: number;
          sale_id: string;
          tax_deduction?: number;
        };
        Update: {
          espp_purchase_id?: string | null;
          event_id?: string | null;
          exercise_deduction?: number;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          quantity?: number;
          sale_id?: string;
          tax_deduction?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_espp_purchase_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'espp_purchase_id'];
            isOneToOne: false;
            referencedRelation: 'espp_purchases';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_espp_purchase_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'espp_purchase_id'];
            isOneToOne: false;
            referencedRelation: 'v_espp_lots';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_event_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'event_id'];
            isOneToOne: false;
            referencedRelation: 'equity_events';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_event_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'event_id'];
            isOneToOne: false;
            referencedRelation: 'v_equity_lots';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_sale_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'sale_id'];
            isOneToOne: false;
            referencedRelation: 'equity_sales';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
        ];
      };
      equity_sales: {
        Row: {
          bank_inr: number | null;
          bank_on: string | null;
          brokerage: number;
          currency: string;
          fx: number;
          id: string;
          notes: string | null;
          other_fees: number;
          owner_id: string;
          portfolio_id: string;
          price: number;
          security_id: string;
          sold_on: string;
        };
        ComputedFields: never;
        Insert: {
          bank_inr?: number | null;
          bank_on?: string | null;
          brokerage?: number;
          currency: string;
          fx: number;
          id?: string;
          notes?: string | null;
          other_fees?: number;
          owner_id?: string;
          portfolio_id: string;
          price: number;
          security_id: string;
          sold_on: string;
        };
        Update: {
          bank_inr?: number | null;
          bank_on?: string | null;
          brokerage?: number;
          currency?: string;
          fx?: number;
          id?: string;
          notes?: string | null;
          other_fees?: number;
          owner_id?: string;
          portfolio_id?: string;
          price?: number;
          security_id?: string;
          sold_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'equity_sales_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sales_owner_id_security_id_fkey';
            columns: ['owner_id', 'security_id'];
            isOneToOne: false;
            referencedRelation: 'equity_securities';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      equity_schedule: {
        Row: {
          grant_id: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          scheduled_on: string;
        };
        ComputedFields: never;
        Insert: {
          grant_id: string;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          quantity: number;
          scheduled_on: string;
        };
        Update: {
          grant_id?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          quantity?: number;
          scheduled_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'equity_schedule_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'equity_schedule_owner_id_portfolio_id_grant_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'grant_id'];
            isOneToOne: false;
            referencedRelation: 'equity_grants';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
        ];
      };
      equity_securities: {
        Row: {
          address: string | null;
          country_code: string | null;
          country_name: string | null;
          currency: string;
          entity_nature: string | null;
          id: string;
          market: string;
          name: string;
          owner_id: string;
          private_price: number | null;
          private_price_date: string | null;
          symbol: string | null;
          zip_code: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          country_code?: string | null;
          country_name?: string | null;
          currency?: string;
          entity_nature?: string | null;
          id?: string;
          market?: string;
          name: string;
          owner_id?: string;
          private_price?: number | null;
          private_price_date?: string | null;
          symbol?: string | null;
          zip_code?: string | null;
        };
        Update: {
          address?: string | null;
          country_code?: string | null;
          country_name?: string | null;
          currency?: string;
          entity_nature?: string | null;
          id?: string;
          market?: string;
          name?: string;
          owner_id?: string;
          private_price?: number | null;
          private_price_date?: string | null;
          symbol?: string | null;
          zip_code?: string | null;
        };
        Relationships: [];
      };
      espp_offerings: {
        Row: {
          ends_on: string;
          first_purchase_on: string | null;
          id: string;
          label: string;
          owner_id: string;
          portfolio_id: string;
          reference: string | null;
          second_purchase_on: string | null;
          starts_on: string;
          wallet_id: string;
        };
        ComputedFields: never;
        Insert: {
          ends_on: string;
          first_purchase_on?: string | null;
          id?: string;
          label: string;
          owner_id?: string;
          portfolio_id: string;
          reference?: string | null;
          second_purchase_on?: string | null;
          starts_on: string;
          wallet_id: string;
        };
        Update: {
          ends_on?: string;
          first_purchase_on?: string | null;
          id?: string;
          label?: string;
          owner_id?: string;
          portfolio_id?: string;
          reference?: string | null;
          second_purchase_on?: string | null;
          starts_on?: string;
          wallet_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'espp_offerings_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'espp_offerings_owner_id_portfolio_id_wallet_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'wallet_id'];
            isOneToOne: false;
            referencedRelation: 'espp_wallets';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'espp_offerings_owner_id_portfolio_id_wallet_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'wallet_id'];
            isOneToOne: false;
            referencedRelation: 'v_espp_wallet_values';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
        ];
      };
      espp_purchases: {
        Row: {
          actual_cost_inr: number | null;
          currency: string;
          delivered_on: string | null;
          fees: number;
          funded_on: string | null;
          id: string;
          offering_id: string;
          owner_id: string;
          payroll_cost_inr: number | null;
          payroll_fmv: number | null;
          payroll_fx: number | null;
          payroll_fx_on: string | null;
          portfolio_id: string;
          price: number;
          purchased_on: string;
          quantity: number;
          reference: string | null;
          refund_amount: number | null;
          refund_on: string | null;
          reported_gain_inr: number | null;
          scheduled_on: string | null;
          tax_basis_inr: number | null;
          tax_paid_inr: number | null;
          tax_units: number | null;
          wallet_amount: number | null;
          wallet_id: string;
        };
        ComputedFields: never;
        Insert: {
          actual_cost_inr?: number | null;
          currency: string;
          delivered_on?: string | null;
          fees?: number;
          funded_on?: string | null;
          id?: string;
          offering_id: string;
          owner_id?: string;
          payroll_cost_inr?: number | null;
          payroll_fmv?: number | null;
          payroll_fx?: number | null;
          payroll_fx_on?: string | null;
          portfolio_id: string;
          price: number;
          purchased_on: string;
          quantity: number;
          reference?: string | null;
          refund_amount?: number | null;
          refund_on?: string | null;
          reported_gain_inr?: number | null;
          scheduled_on?: string | null;
          tax_basis_inr?: number | null;
          tax_paid_inr?: number | null;
          tax_units?: number | null;
          wallet_amount?: number | null;
          wallet_id: string;
        };
        Update: {
          actual_cost_inr?: number | null;
          currency?: string;
          delivered_on?: string | null;
          fees?: number;
          funded_on?: string | null;
          id?: string;
          offering_id?: string;
          owner_id?: string;
          payroll_cost_inr?: number | null;
          payroll_fmv?: number | null;
          payroll_fx?: number | null;
          payroll_fx_on?: string | null;
          portfolio_id?: string;
          price?: number;
          purchased_on?: string;
          quantity?: number;
          reference?: string | null;
          refund_amount?: number | null;
          refund_on?: string | null;
          reported_gain_inr?: number | null;
          scheduled_on?: string | null;
          tax_basis_inr?: number | null;
          tax_paid_inr?: number | null;
          tax_units?: number | null;
          wallet_amount?: number | null;
          wallet_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'espp_purchases_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'espp_purchases_owner_id_portfolio_id_wallet_id_offering_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'wallet_id', 'offering_id'];
            isOneToOne: false;
            referencedRelation: 'espp_offerings';
            referencedColumns: ['owner_id', 'portfolio_id', 'wallet_id', 'id'];
          },
        ];
      };
      espp_wallet_entries: {
        Row: {
          amount: number;
          id: string;
          kind: string;
          offering_id: string | null;
          owner_id: string;
          portfolio_id: string;
          posted_on: string;
          reference: string | null;
          to_offering_id: string | null;
          wallet_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          id?: string;
          kind: string;
          offering_id?: string | null;
          owner_id?: string;
          portfolio_id: string;
          posted_on: string;
          reference?: string | null;
          to_offering_id?: string | null;
          wallet_id: string;
        };
        Update: {
          amount?: number;
          id?: string;
          kind?: string;
          offering_id?: string | null;
          owner_id?: string;
          portfolio_id?: string;
          posted_on?: string;
          reference?: string | null;
          to_offering_id?: string | null;
          wallet_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'espp_wallet_entries_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'espp_wallet_entries_owner_id_portfolio_id_wallet_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'wallet_id'];
            isOneToOne: false;
            referencedRelation: 'espp_wallets';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'espp_wallet_entries_owner_id_portfolio_id_wallet_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'wallet_id'];
            isOneToOne: false;
            referencedRelation: 'v_espp_wallet_values';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'espp_wallet_entries_owner_id_portfolio_id_wallet_id_offeri_fkey';
            columns: ['owner_id', 'portfolio_id', 'wallet_id', 'offering_id'];
            isOneToOne: false;
            referencedRelation: 'espp_offerings';
            referencedColumns: ['owner_id', 'portfolio_id', 'wallet_id', 'id'];
          },
          {
            foreignKeyName: 'espp_wallet_entries_owner_id_portfolio_id_wallet_id_to_off_fkey';
            columns: ['owner_id', 'portfolio_id', 'wallet_id', 'to_offering_id'];
            isOneToOne: false;
            referencedRelation: 'espp_offerings';
            referencedColumns: ['owner_id', 'portfolio_id', 'wallet_id', 'id'];
          },
        ];
      };
      espp_wallets: {
        Row: {
          currency: string;
          id: string;
          mode: string;
          owner_id: string;
          portfolio_id: string;
          security_id: string;
          tracked_from: string;
        };
        ComputedFields: never;
        Insert: {
          currency: string;
          id?: string;
          mode: string;
          owner_id?: string;
          portfolio_id: string;
          security_id: string;
          tracked_from: string;
        };
        Update: {
          currency?: string;
          id?: string;
          mode?: string;
          owner_id?: string;
          portfolio_id?: string;
          security_id?: string;
          tracked_from?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'espp_wallets_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'espp_wallets_owner_id_security_id_fkey';
            columns: ['owner_id', 'security_id'];
            isOneToOne: false;
            referencedRelation: 'equity_securities';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      expense_budgets: {
        Row: {
          amount: number | null;
          category_id: string;
          created_at: string;
          from_month: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount?: number | null;
          category_id: string;
          created_at?: string;
          from_month: string;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          amount?: number | null;
          category_id?: string;
          created_at?: string;
          from_month?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'expense_budgets_category_fkey';
            columns: ['owner_id', 'category_id'];
            isOneToOne: false;
            referencedRelation: 'expense_categories';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'expense_budgets_portfolio_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      expense_categories: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          kind: string;
          name: string;
          owner_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          kind?: string;
          name: string;
          owner_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          kind?: string;
          name?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      expense_entries: {
        Row: {
          amount: number;
          card_id: string | null;
          category_id: string;
          created_at: string;
          id: string;
          note: string | null;
          owner_id: string;
          paid_by: string | null;
          portfolio_id: string;
          recurring_id: string | null;
          recurring_month: string | null;
          spent_on: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          card_id?: string | null;
          category_id: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          owner_id?: string;
          paid_by?: string | null;
          portfolio_id: string;
          recurring_id?: string | null;
          recurring_month?: string | null;
          spent_on: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          card_id?: string | null;
          category_id?: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          owner_id?: string;
          paid_by?: string | null;
          portfolio_id?: string;
          recurring_id?: string | null;
          recurring_month?: string | null;
          spent_on?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'expense_entries_card_fkey';
            columns: ['owner_id', 'card_id'];
            isOneToOne: false;
            referencedRelation: 'credit_cards';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'expense_entries_category_fkey';
            columns: ['owner_id', 'category_id'];
            isOneToOne: false;
            referencedRelation: 'expense_categories';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'expense_entries_portfolio_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'expense_entries_recurring_fkey';
            columns: ['owner_id', 'recurring_id'];
            isOneToOne: false;
            referencedRelation: 'recurring_expenses';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      fa_prices: {
        Row: {
          closes: NonNullable<Json>;
          instrument_type: string | null;
          name: string | null;
          splits: NonNullable<Json>;
          symbol: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          closes: NonNullable<Json>;
          instrument_type?: string | null;
          name?: string | null;
          splits?: NonNullable<Json>;
          symbol: string;
          updated_at?: string;
          year: number;
        };
        Update: {
          closes?: NonNullable<Json>;
          instrument_type?: string | null;
          name?: string | null;
          splits?: NonNullable<Json>;
          symbol?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [];
      };
      fa_rates: {
        Row: {
          rates: NonNullable<Json>;
          source: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          rates: NonNullable<Json>;
          source: string;
          updated_at?: string;
          year: number;
        };
        Update: {
          rates?: NonNullable<Json>;
          source?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [];
      };
      fixed_deposits: {
        Row: {
          bank: string;
          compounding: string;
          created_at: string;
          id: string;
          maturity_date: string;
          owner_id: string;
          portfolio_id: string;
          principal: number;
          rate: number;
          start_date: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bank: string;
          compounding?: string;
          created_at?: string;
          id?: string;
          maturity_date: string;
          owner_id?: string;
          portfolio_id: string;
          principal: number;
          rate: number;
          start_date: string;
          updated_at?: string;
        };
        Update: {
          bank?: string;
          compounding?: string;
          created_at?: string;
          id?: string;
          maturity_date?: string;
          owner_id?: string;
          portfolio_id?: string;
          principal?: number;
          rate?: number;
          start_date?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fixed_deposits_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      foreign_companies: {
        Row: {
          address: string | null;
          country_code: string | null;
          country_name: string | null;
          created_at: string;
          entity_nature: string | null;
          id: string;
          name: string | null;
          owner_id: string;
          symbol: string;
          updated_at: string;
          zip_code: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          country_code?: string | null;
          country_name?: string | null;
          created_at?: string;
          entity_nature?: string | null;
          id?: string;
          name?: string | null;
          owner_id?: string;
          symbol: string;
          updated_at?: string;
          zip_code?: string | null;
        };
        Update: {
          address?: string | null;
          country_code?: string | null;
          country_name?: string | null;
          created_at?: string;
          entity_nature?: string | null;
          id?: string;
          name?: string | null;
          owner_id?: string;
          symbol?: string;
          updated_at?: string;
          zip_code?: string | null;
        };
        Relationships: [];
      };
      foreign_holding_adjustments: {
        Row: {
          effective_on: string;
          id: string;
          kind: string;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          symbol: string;
        };
        ComputedFields: never;
        Insert: {
          effective_on: string;
          id?: string;
          kind: string;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          symbol: string;
        };
        Update: {
          effective_on?: string;
          id?: string;
          kind?: string;
          owner_id?: string;
          portfolio_id?: string;
          quantity?: number;
          symbol?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'foreign_holding_adjustments_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      foreign_holdings: {
        Row: {
          avg_price: number | null;
          buy_commission: number;
          created_at: string;
          currency: string;
          id: string;
          invested: number;
          market: string;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          symbol: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avg_price?: never;
          buy_commission?: number;
          created_at?: string;
          currency: string;
          id?: string;
          invested: number;
          market: string;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          symbol: string;
          updated_at?: string;
        };
        Update: {
          avg_price?: never;
          buy_commission?: number;
          created_at?: string;
          currency?: string;
          id?: string;
          invested?: number;
          market?: string;
          owner_id?: string;
          portfolio_id?: string;
          quantity?: number;
          symbol?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'foreign_holdings_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      foreign_trades: {
        Row: {
          amount: number;
          commission: number;
          currency: string;
          entry_date: string;
          id: string;
          market: string;
          owner_id: string;
          portfolio_id: string;
          price: number;
          quantity: number;
          sequence_no: number;
          side: string;
          symbol: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          commission: number;
          currency?: string;
          entry_date: string;
          id?: string;
          market?: string;
          owner_id: string;
          portfolio_id: string;
          price: number;
          quantity: number;
          sequence_no: number;
          side: string;
          symbol: string;
        };
        Update: {
          amount?: number;
          commission?: number;
          currency?: string;
          entry_date?: string;
          id?: string;
          market?: string;
          owner_id?: string;
          portfolio_id?: string;
          price?: number;
          quantity?: number;
          sequence_no?: number;
          side?: string;
          symbol?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'foreign_trades_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      foreign_wallet_movements: {
        Row: {
          amount: number;
          bank_fee: number | null;
          currency: string;
          entry_date: string;
          exchange_rate: number | null;
          gross_amount: number | null;
          gst: number | null;
          id: string;
          inr_amount: number | null;
          name: string | null;
          owner_id: string;
          portfolio_id: string;
          side: string;
          symbol: string | null;
          tax_withheld: number | null;
          tcs: number | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_fee?: number | null;
          currency?: string;
          entry_date: string;
          exchange_rate?: number | null;
          gross_amount?: number | null;
          gst?: number | null;
          id?: string;
          inr_amount?: number | null;
          name?: string | null;
          owner_id: string;
          portfolio_id: string;
          side: string;
          symbol?: string | null;
          tax_withheld?: number | null;
          tcs?: number | null;
        };
        Update: {
          amount?: number;
          bank_fee?: number | null;
          currency?: string;
          entry_date?: string;
          exchange_rate?: number | null;
          gross_amount?: number | null;
          gst?: number | null;
          id?: string;
          inr_amount?: number | null;
          name?: string | null;
          owner_id?: string;
          portfolio_id?: string;
          side?: string;
          symbol?: string | null;
          tax_withheld?: number | null;
          tcs?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'foreign_wallet_movements_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      fx_latest: {
        Row: {
          is_manual: boolean;
          pair: string;
          prev_rate: number | null;
          prev_rate_date: string | null;
          rate: number;
          rate_date: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          is_manual?: boolean;
          pair: string;
          prev_rate?: number | null;
          prev_rate_date?: string | null;
          rate: number;
          rate_date: string;
          updated_at?: string;
        };
        Update: {
          is_manual?: boolean;
          pair?: string;
          prev_rate?: number | null;
          prev_rate_date?: string | null;
          rate?: number;
          rate_date?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      indmoney_accounts: {
        Row: {
          client_id: string;
          created_at: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          client_id: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          client_id?: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'indmoney_accounts_portfolio_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      insurance_payments: {
        Row: {
          amount: number;
          created_at: string;
          due_date: string | null;
          id: string;
          owner_id: string;
          paid_on: string;
          policy_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          due_date?: string | null;
          id?: string;
          owner_id?: string;
          paid_on: string;
          policy_id: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          due_date?: string | null;
          id?: string;
          owner_id?: string;
          paid_on?: string;
          policy_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'insurance_payments_policy_fkey';
            columns: ['owner_id', 'policy_id'];
            isOneToOne: false;
            referencedRelation: 'insurance_policies';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      insurance_policies: {
        Row: {
          cover_amount: number | null;
          created_at: string;
          end_date: string | null;
          id: string;
          insurer: string;
          last_premium_date: string | null;
          maturity_amount: number | null;
          next_due_date: string | null;
          nominee: string | null;
          notes: string | null;
          owner_id: string;
          plan_name: string | null;
          policy_number: string | null;
          policy_type: string;
          portfolio_id: string;
          premium: number;
          premium_frequency: string;
          start_date: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          cover_amount?: number | null;
          created_at?: string;
          end_date?: string | null;
          id?: string;
          insurer: string;
          last_premium_date?: string | null;
          maturity_amount?: number | null;
          next_due_date?: string | null;
          nominee?: string | null;
          notes?: string | null;
          owner_id?: string;
          plan_name?: string | null;
          policy_number?: string | null;
          policy_type: string;
          portfolio_id: string;
          premium: number;
          premium_frequency?: string;
          start_date: string;
          updated_at?: string;
        };
        Update: {
          cover_amount?: number | null;
          created_at?: string;
          end_date?: string | null;
          id?: string;
          insurer?: string;
          last_premium_date?: string | null;
          maturity_amount?: number | null;
          next_due_date?: string | null;
          nominee?: string | null;
          notes?: string | null;
          owner_id?: string;
          plan_name?: string | null;
          policy_number?: string | null;
          policy_type?: string;
          portfolio_id?: string;
          premium?: number;
          premium_frequency?: string;
          start_date?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'insurance_policies_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      job_runs: {
        Row: {
          finished_at: string | null;
          id: number;
          job: string;
          message: string | null;
          started_at: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          finished_at?: string | null;
          id?: never;
          job: string;
          message?: string | null;
          started_at?: string;
          status: string;
        };
        Update: {
          finished_at?: string | null;
          id?: never;
          job?: string;
          message?: string | null;
          started_at?: string;
          status?: string;
        };
        Relationships: [];
      };
      job_triggers: {
        Row: {
          job: string;
          triggered_at: string;
          triggered_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          job: string;
          triggered_at: string;
          triggered_by?: string | null;
        };
        Update: {
          job?: string;
          triggered_at?: string;
          triggered_by?: string | null;
        };
        Relationships: [];
      };
      kite_accounts: {
        Row: {
          api_key: string;
          api_secret_id: string;
          created_at: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          api_key: string;
          api_secret_id: string;
          created_at?: string;
          id?: string;
          owner_id: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          api_key?: string;
          api_secret_id?: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'kite_accounts_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: true;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      mf_holdings: {
        Row: {
          created_at: string;
          folio: string | null;
          id: string;
          invested: number;
          owner_id: string;
          portfolio_id: string;
          scheme_code: string | null;
          scheme_name: string;
          units: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          folio?: string | null;
          id?: string;
          invested?: number;
          owner_id?: string;
          portfolio_id: string;
          scheme_code?: string | null;
          scheme_name: string;
          units?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          folio?: string | null;
          id?: string;
          invested?: number;
          owner_id?: string;
          portfolio_id?: string;
          scheme_code?: string | null;
          scheme_name?: string;
          units?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'mf_holdings_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      mf_nav_latest: {
        Row: {
          category: string | null;
          nav: number;
          nav_date: string;
          prev_nav: number | null;
          prev_nav_date: string | null;
          scheme_code: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          nav: number;
          nav_date: string;
          prev_nav?: number | null;
          prev_nav_date?: string | null;
          scheme_code: string;
          updated_at?: string;
        };
        Update: {
          category?: string | null;
          nav?: number;
          nav_date?: string;
          prev_nav?: number | null;
          prev_nav_date?: string | null;
          scheme_code?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      mf_transactions: {
        Row: {
          amount: number | null;
          balance: number | null;
          created_at: string;
          description: string;
          folio: string;
          id: string;
          nav: number | null;
          owner_id: string;
          portfolio_id: string;
          scheme_code: string | null;
          scheme_name: string;
          source_key: string;
          stamp_duty: number | null;
          transaction_date: string;
          transaction_side: string | null;
          transaction_type: string;
          units: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount?: number | null;
          balance?: number | null;
          created_at?: string;
          description: string;
          folio?: string;
          id?: string;
          nav?: number | null;
          owner_id?: string;
          portfolio_id: string;
          scheme_code?: string | null;
          scheme_name: string;
          source_key: string;
          stamp_duty?: number | null;
          transaction_date: string;
          transaction_side?: never;
          transaction_type: string;
          units?: number | null;
          updated_at?: string;
        };
        Update: {
          amount?: number | null;
          balance?: number | null;
          created_at?: string;
          description?: string;
          folio?: string;
          id?: string;
          nav?: number | null;
          owner_id?: string;
          portfolio_id?: string;
          scheme_code?: string | null;
          scheme_name?: string;
          source_key?: string;
          stamp_duty?: number | null;
          transaction_date?: string;
          transaction_side?: never;
          transaction_type?: string;
          units?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'mf_transactions_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      mf_xirr: {
        Row: {
          as_of: string;
          created_at: string;
          holding_id: string | null;
          id: string;
          live_xirr: number | null;
          owner_id: string;
          portfolio_id: string | null;
          scope: string;
          updated_at: string;
          xirr: number | null;
        };
        ComputedFields: never;
        Insert: {
          as_of: string;
          created_at?: string;
          holding_id?: string | null;
          id?: string;
          live_xirr?: number | null;
          owner_id?: string;
          portfolio_id?: string | null;
          scope: string;
          updated_at?: string;
          xirr?: number | null;
        };
        Update: {
          as_of?: string;
          created_at?: string;
          holding_id?: string | null;
          id?: string;
          live_xirr?: number | null;
          owner_id?: string;
          portfolio_id?: string | null;
          scope?: string;
          updated_at?: string;
          xirr?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'mf_xirr_holding_id_fkey';
            columns: ['holding_id'];
            isOneToOne: false;
            referencedRelation: 'mf_holdings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'mf_xirr_holding_id_fkey';
            columns: ['holding_id'];
            isOneToOne: false;
            referencedRelation: 'v_mf_holdings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'mf_xirr_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      nps_contributions: {
        Row: {
          account: string;
          amount: number;
          contribution_date: string;
          contributor: string;
          created_at: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account: string;
          amount: number;
          contribution_date: string;
          contributor: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          account?: string;
          amount?: number;
          contribution_date?: string;
          contributor?: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'nps_contributions_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      nps_holdings: {
        Row: {
          account: string;
          created_at: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          scheme_class: string;
          scheme_code: string | null;
          scheme_name: string;
          units: number;
          units_as_of: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          scheme_class: string;
          scheme_code?: string | null;
          scheme_name: string;
          units?: number;
          units_as_of?: string | null;
          updated_at?: string;
        };
        Update: {
          account?: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          scheme_class?: string;
          scheme_code?: string | null;
          scheme_name?: string;
          units?: number;
          units_as_of?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'nps_holdings_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      nps_nav_latest: {
        Row: {
          is_manual: boolean;
          nav: number;
          nav_date: string;
          prev_nav: number | null;
          prev_nav_date: string | null;
          scheme_code: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          is_manual?: boolean;
          nav: number;
          nav_date: string;
          prev_nav?: number | null;
          prev_nav_date?: string | null;
          scheme_code: string;
          updated_at?: string;
        };
        Update: {
          is_manual?: boolean;
          nav?: number;
          nav_date?: string;
          prev_nav?: number | null;
          prev_nav_date?: string | null;
          scheme_code?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      nps_xirr: {
        Row: {
          account: string | null;
          as_of: string;
          created_at: string;
          id: string;
          owner_id: string;
          portfolio_id: string | null;
          scope: string;
          updated_at: string;
          xirr: number | null;
        };
        ComputedFields: never;
        Insert: {
          account?: string | null;
          as_of: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string | null;
          scope: string;
          updated_at?: string;
          xirr?: number | null;
        };
        Update: {
          account?: string | null;
          as_of?: string;
          created_at?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string | null;
          scope?: string;
          updated_at?: string;
          xirr?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'nps_xirr_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      pf_companies: {
        Row: {
          company: string;
          created_at: string;
          exit_date: string | null;
          id: string;
          owner_id: string;
          portfolio_id: string;
          start_date: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company: string;
          created_at?: string;
          exit_date?: string | null;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          start_date: string;
          updated_at?: string;
        };
        Update: {
          company?: string;
          created_at?: string;
          exit_date?: string | null;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          start_date?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'pf_companies_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      pf_entries: {
        Row: {
          company: string;
          contribution_type: string;
          created_at: string;
          employee_amount: number;
          employer_amount: number;
          id: string;
          owner_id: string;
          pension_amount: number;
          portfolio_id: string;
          transaction_date: string;
          updated_at: string;
          wage_month: string | null;
          wage_year: number | null;
        };
        ComputedFields: never;
        Insert: {
          company: string;
          contribution_type: string;
          created_at?: string;
          employee_amount?: number;
          employer_amount?: number;
          id?: string;
          owner_id?: string;
          pension_amount?: number;
          portfolio_id: string;
          transaction_date: string;
          updated_at?: string;
          wage_month?: string | null;
          wage_year?: number | null;
        };
        Update: {
          company?: string;
          contribution_type?: string;
          created_at?: string;
          employee_amount?: number;
          employer_amount?: number;
          id?: string;
          owner_id?: string;
          pension_amount?: number;
          portfolio_id?: string;
          transaction_date?: string;
          updated_at?: string;
          wage_month?: string | null;
          wage_year?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'pf_entries_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      portfolio_snapshots: {
        Row: {
          card_dues: number;
          espp_invested: number | null;
          espp_pending_value: number;
          espp_value: number;
          espp_wallet_value: number;
          fd_value: number;
          foreign_wallet_value: number;
          id: string;
          india_stocks_invested: number | null;
          india_stocks_value: number;
          mf_invested: number | null;
          mf_value: number;
          nps_value: number;
          owner_id: string;
          pf_balance: number;
          portfolio_id: string;
          ppf_balance: number;
          rsu_esop_value: number;
          savings: number;
          snap_date: string;
          us_stocks_invested: number | null;
          us_stocks_value: number | null;
        };
        ComputedFields: never;
        Insert: {
          card_dues?: number;
          espp_invested?: number | null;
          espp_pending_value?: number;
          espp_value?: number;
          espp_wallet_value?: number;
          fd_value?: number;
          foreign_wallet_value?: number;
          id?: string;
          india_stocks_invested?: number | null;
          india_stocks_value?: number;
          mf_invested?: number | null;
          mf_value?: number;
          nps_value?: number;
          owner_id?: string;
          pf_balance?: number;
          portfolio_id: string;
          ppf_balance?: number;
          rsu_esop_value?: number;
          savings?: number;
          snap_date: string;
          us_stocks_invested?: number | null;
          us_stocks_value?: number | null;
        };
        Update: {
          card_dues?: number;
          espp_invested?: number | null;
          espp_pending_value?: number;
          espp_value?: number;
          espp_wallet_value?: number;
          fd_value?: number;
          foreign_wallet_value?: number;
          id?: string;
          india_stocks_invested?: number | null;
          india_stocks_value?: number;
          mf_invested?: number | null;
          mf_value?: number;
          nps_value?: number;
          owner_id?: string;
          pf_balance?: number;
          portfolio_id?: string;
          ppf_balance?: number;
          rsu_esop_value?: number;
          savings?: number;
          snap_date?: string;
          us_stocks_invested?: number | null;
          us_stocks_value?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'portfolio_snapshots_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      portfolios: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          owner_id: string;
          sort_order: number;
          tax_slab: number | null;
          us_cash: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          owner_id?: string;
          sort_order?: number;
          tax_slab?: number | null;
          us_cash?: number | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          owner_id?: string;
          sort_order?: number;
          tax_slab?: number | null;
          us_cash?: number | null;
        };
        Relationships: [];
      };
      ppf_entries: {
        Row: {
          account: string;
          amount: number;
          created_at: string;
          entry_date: string;
          entry_type: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account: string;
          amount: number;
          created_at?: string;
          entry_date: string;
          entry_type: string;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          account?: string;
          amount?: number;
          created_at?: string;
          entry_date?: string;
          entry_type?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ppf_entries_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      recurring_expenses: {
        Row: {
          amount: number;
          card_id: string | null;
          category_id: string;
          created_at: string;
          day_of_month: number;
          end_month: string | null;
          id: string;
          is_active: boolean;
          note: string | null;
          owner_id: string;
          paid_by: string | null;
          portfolio_id: string;
          start_month: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          card_id?: string | null;
          category_id: string;
          created_at?: string;
          day_of_month: number;
          end_month?: string | null;
          id?: string;
          is_active?: boolean;
          note?: string | null;
          owner_id?: string;
          paid_by?: string | null;
          portfolio_id: string;
          start_month: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          card_id?: string | null;
          category_id?: string;
          created_at?: string;
          day_of_month?: number;
          end_month?: string | null;
          id?: string;
          is_active?: boolean;
          note?: string | null;
          owner_id?: string;
          paid_by?: string | null;
          portfolio_id?: string;
          start_month?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recurring_expenses_card_fkey';
            columns: ['owner_id', 'card_id'];
            isOneToOne: false;
            referencedRelation: 'credit_cards';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'recurring_expenses_category_fkey';
            columns: ['owner_id', 'category_id'];
            isOneToOne: false;
            referencedRelation: 'expense_categories';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'recurring_expenses_portfolio_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      savings_accounts: {
        Row: {
          balance: number;
          bank: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          balance?: number;
          bank: string;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          updated_at?: string;
        };
        Update: {
          balance?: number;
          bank?: string;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'savings_accounts_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      settings: {
        Row: {
          id: string;
          key: string;
          owner_id: string;
          value: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          key: string;
          owner_id?: string;
          value?: NonNullable<Json>;
        };
        Update: {
          id?: string;
          key?: string;
          owner_id?: string;
          value?: NonNullable<Json>;
        };
        Relationships: [];
      };
      stock_holdings: {
        Row: {
          avg_price: number | null;
          created_at: string;
          currency: string;
          id: string;
          invested: number;
          market: string;
          name: string | null;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          symbol: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avg_price?: number | null;
          created_at?: string;
          currency?: string;
          id?: string;
          invested?: number;
          market?: string;
          name?: string | null;
          owner_id?: string;
          portfolio_id: string;
          quantity?: number;
          symbol: string;
          updated_at?: string;
        };
        Update: {
          avg_price?: number | null;
          created_at?: string;
          currency?: string;
          id?: string;
          invested?: number;
          market?: string;
          name?: string | null;
          owner_id?: string;
          portfolio_id?: string;
          quantity?: number;
          symbol?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_holdings_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_price_latest: {
        Row: {
          close: number;
          is_manual: boolean;
          market: string;
          prev_close: number | null;
          prev_price_date: string | null;
          price_date: string;
          source: string | null;
          symbol: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          close: number;
          is_manual?: boolean;
          market: string;
          prev_close?: number | null;
          prev_price_date?: string | null;
          price_date: string;
          source?: string | null;
          symbol: string;
          updated_at?: string;
        };
        Update: {
          close?: number;
          is_manual?: boolean;
          market?: string;
          prev_close?: number | null;
          prev_price_date?: string | null;
          price_date?: string;
          source?: string | null;
          symbol?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      stock_symbol_map: {
        Row: {
          created_at: string;
          holding_symbol: string;
          id: string;
          owner_id: string;
          trade_symbol: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          holding_symbol: string;
          id?: string;
          owner_id?: string;
          trade_symbol: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          holding_symbol?: string;
          id?: string;
          owner_id?: string;
          trade_symbol?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      stock_trades: {
        Row: {
          created_at: string;
          entry_date: string;
          external_trade_type: string | null;
          id: string;
          instrument_id: string | null;
          order_id: string | null;
          owner_id: string;
          portfolio_id: string;
          price: number;
          quantity: number;
          side: string;
          symbol: string;
          trade_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entry_date: string;
          external_trade_type?: string | null;
          id?: string;
          instrument_id?: string | null;
          order_id?: string | null;
          owner_id?: string;
          portfolio_id: string;
          price: number;
          quantity: number;
          side: string;
          symbol: string;
          trade_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          entry_date?: string;
          external_trade_type?: string | null;
          id?: string;
          instrument_id?: string | null;
          order_id?: string | null;
          owner_id?: string;
          portfolio_id?: string;
          price?: number;
          quantity?: number;
          side?: string;
          symbol?: string;
          trade_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_trades_portfolio_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      us_sync_holdings: {
        Row: {
          avg_price: number;
          id: string;
          invested: number;
          owner_id: string;
          portfolio_id: string;
          quantity: number;
          symbol: string;
        };
        ComputedFields: never;
        Insert: {
          avg_price: number;
          id?: string;
          invested: number;
          owner_id?: string;
          portfolio_id: string;
          quantity: number;
          symbol: string;
        };
        Update: {
          avg_price?: number;
          id?: string;
          invested?: number;
          owner_id?: string;
          portfolio_id?: string;
          quantity?: number;
          symbol?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'us_sync_holdings_sync_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'us_syncs';
            referencedColumns: ['owner_id', 'portfolio_id'];
          },
        ];
      };
      us_syncs: {
        Row: {
          cash: number | null;
          id: string;
          owner_id: string;
          portfolio_id: string;
          synced_at: string;
        };
        ComputedFields: never;
        Insert: {
          cash?: number | null;
          id?: string;
          owner_id?: string;
          portfolio_id: string;
          synced_at?: string;
        };
        Update: {
          cash?: number | null;
          id?: string;
          owner_id?: string;
          portfolio_id?: string;
          synced_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'us_syncs_portfolio_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: true;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
    };
    Views: {
      v_card_bills: {
        Row: {
          amount: number | null;
          balance: number | null;
          card_id: string;
          card_name: string;
          created_at: string;
          due_date: string;
          id: string;
          notes: string | null;
          owner_id: string;
          paid_amount: number;
          paid_on: string | null;
          portfolio_id: string;
          statement_month: string;
          status: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'card_bills_card_id_fkey';
            columns: ['card_id'];
            isOneToOne: false;
            referencedRelation: 'credit_cards';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_cards_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      v_equity_lots: {
        Row: {
          acquisition_expenses_inr: number | null;
          allotted_on: string | null;
          basis_per_share_inr: number | null;
          currency: string | null;
          current_fx: number | null;
          current_price: number | null;
          fees: number;
          fmv: number | null;
          fx: number | null;
          grant_id: string;
          grant_kind: string;
          gross_fmv: number | null;
          held_basis_inr: number | null;
          held_units: number | null;
          id: string;
          kind: string;
          occurred_on: string;
          owner_id: string;
          perquisite: number | null;
          portfolio_id: string;
          price_date: string | null;
          purchase_cost_inr: number | null;
          purchase_price: number | null;
          quantity: number;
          schedule_id: string | null;
          security_id: string;
          sold_units: number;
          tax_paid_inr: number | null;
          tax_units: number;
          unrealized_inr: number | null;
          unrealized_return: number | null;
          value_inr: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'equity_events_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'equity_events_owner_id_portfolio_id_grant_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'grant_id'];
            isOneToOne: false;
            referencedRelation: 'equity_grants';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_events_owner_id_portfolio_id_grant_id_schedule_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'grant_id', 'schedule_id'];
            isOneToOne: false;
            referencedRelation: 'equity_schedule';
            referencedColumns: ['owner_id', 'portfolio_id', 'grant_id', 'id'];
          },
        ];
      };
      v_equity_portfolio_values: {
        Row: {
          owner_id: string | null;
          portfolio_id: string | null;
          value_inr: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      v_equity_sale_details: {
        Row: {
          allotted_on: string | null;
          bank_inr: number | null;
          bank_on: string | null;
          basis_inr: number | null;
          classification: string | null;
          currency: string;
          deductions: number | null;
          effective_fx: number | null;
          espp_purchase_id: string | null;
          event_id: string | null;
          exercise_deduction: number;
          fx: number;
          grant_id: string | null;
          gross: number | null;
          holding_days: number | null;
          id: string;
          net: number | null;
          owner_id: string;
          payout: number | null;
          portfolio_id: string;
          quantity: number;
          realized_inr: number | null;
          return_percent: number | null;
          sale_bank_inr: number | null;
          sale_id: string;
          sale_net: number | null;
          sale_payout: number | null;
          security_id: string;
          sold_on: string;
          tax_basis_inr: number | null;
          tax_deduction: number;
          tax_realized_inr: number | null;
          total_quantity: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_espp_purchase_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'espp_purchase_id'];
            isOneToOne: false;
            referencedRelation: 'espp_purchases';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_espp_purchase_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'espp_purchase_id'];
            isOneToOne: false;
            referencedRelation: 'v_espp_lots';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_event_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'event_id'];
            isOneToOne: false;
            referencedRelation: 'equity_events';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_event_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'event_id'];
            isOneToOne: false;
            referencedRelation: 'v_equity_lots';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
          {
            foreignKeyName: 'equity_sale_lots_owner_id_portfolio_id_sale_id_fkey';
            columns: ['owner_id', 'portfolio_id', 'sale_id'];
            isOneToOne: false;
            referencedRelation: 'equity_sales';
            referencedColumns: ['owner_id', 'portfolio_id', 'id'];
          },
        ];
      };
      v_espp_lots: {
        Row: {
          allotted_on: string | null;
          basis_per_share_inr: number | null;
          cost_inr: number | null;
          current_fx: number | null;
          current_price: number | null;
          held_basis_inr: number | null;
          held_units: number | null;
          id: string;
          offering_id: string;
          owner_id: string;
          pending_cost_inr: number | null;
          portfolio_id: string;
          quantity: number;
          security_id: string;
          sold_units: number;
          tax_basis_inr: number | null;
          value_inr: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'espp_purchases_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      v_espp_wallet_activity: {
        Row: {
          amount: number | null;
          id: string | null;
          kind: string | null;
          offering_id: string | null;
          owner_id: string | null;
          portfolio_id: string | null;
          posted_on: string | null;
          reference: string | null;
          wallet_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      v_espp_wallet_values: {
        Row: {
          balance: number;
          currency: string;
          id: string;
          owner_id: string;
          portfolio_id: string;
          security_id: string;
          value_inr: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'espp_wallets_owner_id_portfolio_id_fkey';
            columns: ['owner_id', 'portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'espp_wallets_owner_id_security_id_fkey';
            columns: ['owner_id', 'security_id'];
            isOneToOne: false;
            referencedRelation: 'equity_securities';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      v_foreign_wallet_balances: {
        Row: {
          balance: number | null;
          currency: string | null;
          owner_id: string | null;
          portfolio_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      v_mf_holdings: {
        Row: {
          created_at: string;
          current_value: number | null;
          day_change: number | null;
          folio: string | null;
          id: string;
          invested: number;
          nav: number | null;
          nav_date: string | null;
          owner_id: string;
          pl: number | null;
          portfolio_id: string;
          prev_nav: number | null;
          scheme_code: string | null;
          scheme_name: string;
          units: number;
          updated_at: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'mf_holdings_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      v_net_worth_positions: {
        Row: {
          avg_price: number | null;
          buy_commission: number | null;
          created_at: string | null;
          currency: string | null;
          id: string | null;
          invested: number | null;
          market: string | null;
          name: string | null;
          owner_id: string | null;
          portfolio_id: string | null;
          quantity: number | null;
          symbol: string | null;
          synced: boolean | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      v_net_worth_wallets: {
        Row: {
          balance: number | null;
          currency: string | null;
          owner_id: string | null;
          portfolio_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      v_stock_holdings: {
        Row: {
          avg_price: number | null;
          created_at: string;
          currency: string;
          current_value: number | null;
          day_change: number | null;
          id: string;
          invested: number;
          last_close: number | null;
          market: string;
          name: string | null;
          owner_id: string;
          pl: number | null;
          portfolio_id: string;
          prev_close: number | null;
          price_date: string | null;
          quantity: number;
          symbol: string;
          updated_at: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'stock_holdings_portfolio_id_fkey';
            columns: ['portfolio_id'];
            isOneToOne: false;
            referencedRelation: 'portfolios';
            referencedColumns: ['id'];
          },
        ];
      };
      v_stock_positions: {
        Row: {
          avg_price: number | null;
          buy_commission: number | null;
          created_at: string | null;
          currency: string | null;
          id: string | null;
          invested: number | null;
          market: string | null;
          name: string | null;
          owner_id: string | null;
          portfolio_id: string | null;
          quantity: number | null;
          symbol: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      await_cams_statement: {
        Args: { p_from_date: string; p_portfolio: string; p_runner: string; p_to_date: string };
        Returns: {
          claimed: boolean;
          next_allowed_at: string;
        }[];
      };
      cams_job_settings: {
        Args: Record<PropertyKey, never>;
        Returns: {
          confirmation_text: string;
          email: string;
          gmail_app_password: string;
          gmail_email: string;
          owner_id: string;
          pan: string;
          pdf_password: string;
          portfolio_id: string;
        }[];
      };
      check_cams_sync: {
        Args: { p_portfolio: string };
        Returns: {
          claimed: boolean;
          next_allowed_at: string;
          runner: string;
        }[];
      };
      claim_job_trigger: {
        Args: { p_job: string };
        Returns: {
          claimed: boolean;
          claimed_at: string;
          next_allowed_at: string;
        }[];
      };
      delete_equity_sale: { Args: { p_id: string; p_portfolio: string }; Returns: undefined };
      export_equity_ledger: { Args: Record<PropertyKey, never>; Returns: Json };
      import_cams_sync: { Args: { p_request: string; p_sync: string }; Returns: number };
      import_indian_stocks: {
        Args: { delete_ids: string[]; holdings: Json; target_portfolio: string };
        Returns: number;
      };
      import_us_holdings: {
        Args: { cash?: number; delete_ids: string[]; holdings: Json; target_portfolio: string };
        Returns: number;
      };
      kite_session_checksum: {
        Args: { p_portfolio: string; p_request_token: string };
        Returns: string;
      };
      lock_equity_portfolio: { Args: { p_owner: string; p_portfolio: string }; Returns: undefined };
      normalize_foreign_holding_adjustments: {
        Args: { adjustments: Json; trades: Json };
        Returns: Json;
      };
      pay_insurance_premium: {
        Args: {
          p_amount: number;
          p_due: string;
          p_end?: string;
          p_next_due?: string;
          p_paid_on: string;
          p_policy: string;
        };
        Returns: string;
      };
      reconcile_foreign_holdings: { Args: { target_portfolio: string }; Returns: undefined };
      release_job_trigger: { Args: { p_at: string; p_job: string }; Returns: undefined };
      request_cams_sync: {
        Args: { p_from_date: string; p_portfolio: string; p_runner?: string };
        Returns: {
          claimed: boolean;
          next_allowed_at: string;
        }[];
      };
      require_cams_portfolio: {
        Args: { p_owner: string; p_portfolio: string };
        Returns: undefined;
      };
      restore_espp_activity: { Args: { p_entries: Json; p_purchases: Json }; Returns: undefined };
      save_cams_investor: {
        Args: {
          p_confirmation_text: string;
          p_email: string;
          p_gmail_app_password?: string;
          p_gmail_email?: string;
          p_pan?: string;
          p_pdf_password?: string;
          p_portfolio: string;
        };
        Returns: string;
      };
      save_equity_sale: {
        Args: {
          p_bank_inr?: number;
          p_bank_on?: string;
          p_brokerage: number;
          p_currency: string;
          p_fx: number;
          p_id: string;
          p_lots: Json;
          p_notes?: string;
          p_other_fees: number;
          p_portfolio: string;
          p_price: number;
          p_security: string;
          p_sold_on: string;
        };
        Returns: undefined;
      };
      save_kite_account: {
        Args: { p_api_key: string; p_api_secret?: string; p_portfolio: string };
        Returns: string;
      };
      save_us_sync: {
        Args: { cash?: number; holdings: Json; target_portfolio: string };
        Returns: string;
      };
      store_connection_secret: { Args: { p_id: string; p_value: string }; Returns: string };
      undo_insurance_premium: { Args: { p_end?: string; p_payment: string }; Returns: undefined };
      upsert_fx_rate: {
        Args: { p_date: string; p_pair: string; p_rate: number };
        Returns: undefined;
      };
      upsert_mf_nav: {
        Args: { p_category?: string; p_code: string; p_date: string; p_nav: number };
        Returns: undefined;
      };
      upsert_nps_nav: {
        Args: { p_code: string; p_date: string; p_nav: number };
        Returns: undefined;
      };
      upsert_stock_price: {
        Args: {
          p_close: number;
          p_date: string;
          p_market: string;
          p_source?: string;
          p_symbol: string;
        };
        Returns: undefined;
      };
      validate_equity_grant: {
        Args: { p_grant: string; p_owner: string; p_portfolio: string };
        Returns: undefined;
      };
      validate_espp_wallet: { Args: { p_wallet: string }; Returns: undefined };
      write_foreign_holding_adjustment: {
        Args: {
          adjustment: Json;
          adjustment_id?: string;
          remove_adjustment?: boolean;
          target_portfolio: string;
          ticker: string;
        };
        Returns: undefined;
      };
      write_foreign_ledger: {
        Args: {
          entries: Json;
          entry_id?: string;
          expected?: Json;
          include_duplicates?: number[];
          ledger: string;
          operation: string;
          preview?: boolean;
          target_portfolio: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
