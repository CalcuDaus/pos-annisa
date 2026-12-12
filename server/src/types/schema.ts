import { t, type TSchema } from "elysia";

export const ApiResponseSchema = <T extends TSchema>(dataSchema: T) =>
  t.Object({
    success: t.Boolean(),
    data: t.Optional(dataSchema),
    error: t.Optional(
      t.Object({
        code: t.String(),
        message: t.String(),
        details: t.Optional(t.Any()),
      })
    ),
  });

export const CheckoutItemSchema = t.Object({
  productId: t.Numeric(),
  quantity: t.Numeric(),
});

export const CheckoutRequestSchema = t.Object({
  customerId: t.Optional(t.Numeric()),
  accountId: t.Numeric(),
  paymentMethod: t.Union([t.Literal("Tunai"), t.Literal("QRIS"), t.Literal("Transfer")]),
  payment: t.Numeric(),
  branchId: t.Optional(t.String()),
  items: t.Array(CheckoutItemSchema),
});

export const ExchangeRequestSchema = t.Object({
  type: t.Union([t.Literal("cash_to_digital"), t.Literal("digital_to_cash")]),
  cashAccountId: t.Numeric(),
  digitalAccountId: t.Numeric(),
  principalAmount: t.Numeric(),
  adminFee: t.Optional(t.Numeric()),
  feeSettlement: t.Optional(
    t.Union([t.Literal("add_cash"), t.Literal("deduct_cash"), t.Literal("add_digital")])
  ),
  customerName: t.Optional(t.String()),
  customerPhone: t.Optional(t.String()),
  note: t.Optional(t.String()),
  clientTxId: t.Optional(t.String()),
});

export const AccountTransferSchema = t.Object({
  fromAccountId: t.Numeric(),
  toAccountId: t.Numeric(),
  amount: t.Numeric(),
  transferFee: t.Optional(t.Numeric()),
  note: t.Optional(t.String()),
  clientTxId: t.Optional(t.String()),
});

export const SalesMoneySchema = t.Object({
  accountId: t.Numeric(),
  amount: t.Numeric(),
  typeTransaction: t.Union([t.Literal("in"), t.Literal("out")]),
  isProfit: t.Union([t.Literal("profit"), t.Literal("not_profit"), t.Literal("manual")]),
  note: t.Optional(t.String()),
});

export const AccountCreateSchema = t.Object({
  account_name: t.String({ minLength: 2 }),
  balance: t.Optional(t.Numeric()),
  image_url: t.Optional(t.String()),
  is_active: t.Optional(t.Boolean()),
  branch_id: t.Optional(t.String()),
});

export const AccountUpdateSchema = t.Object({
  account_name: t.Optional(t.String({ minLength: 2 })),
  balance: t.Optional(t.Numeric()),
  image_url: t.Optional(t.String()),
  is_active: t.Optional(t.Boolean()),
  branch_id: t.Optional(t.String()),
});
