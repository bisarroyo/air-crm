ALTER TABLE `customer_payment_plans` ADD `distribution_mode` text DEFAULT 'equal' NOT NULL;--> statement-breakpoint
ALTER TABLE `customer_payment_plans` ADD `installment_amount_cents` integer;--> statement-breakpoint
ALTER TABLE `customer_payment_plans` ADD `initial_payment_id` integer REFERENCES customer_payments(id) ON DELETE SET NULL;