'use strict';

/**
 * Default email template HTML bodies.
 * Keyed by template name. Used for the "Reset to Default" action.
 * These match the original seeder definitions.
 */
const EMAIL_WRAPPER = (content, footer = '') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{{store_name}}</title>
<style>
  body { margin: 0; padding: 0; background: #f4f4f4; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #333; }
  .wrapper { max-width: 600px; margin: 40px auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
  .header { background: #1a1a2e; padding: 32px 40px; text-align: center; }
  .header img { max-height: 48px; max-width: 200px; }
  .header h1 { color: #ffffff; margin: 12px 0 0; font-size: 22px; font-weight: 700; letter-spacing: -0.3px; }
  .body { padding: 40px; }
  .body p { line-height: 1.7; font-size: 15px; margin: 0 0 16px; color: #444; }
  .body h2 { font-size: 20px; margin: 0 0 16px; color: #111; }
  .btn { display: inline-block; margin: 20px 0; padding: 14px 32px; background: #6c63ff; color: #fff !important; text-decoration: none; border-radius: 6px; font-size: 15px; font-weight: 700; }
  .info-box { background: #f8f9fa; border-left: 4px solid #6c63ff; border-radius: 4px; padding: 16px 20px; margin: 20px 0; }
  .info-box p { margin: 4px 0; font-size: 14px; color: #555; }
  .info-box strong { color: #111; }
  table.items { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px; }
  table.items th { background: #f4f4f4; text-align: left; padding: 10px 12px; font-weight: 600; color: #555; border-bottom: 2px solid #e0e0e0; }
  table.items td { padding: 10px 12px; border-bottom: 1px solid #f0f0f0; vertical-align: top; }
  table.items tr:last-child td { border-bottom: none; }
  .total-row td { font-weight: 700; font-size: 15px; border-top: 2px solid #e0e0e0; }
  .footer { background: #f8f8f8; border-top: 1px solid #eee; padding: 24px 40px; text-align: center; }
  .footer p { font-size: 12px; color: #999; margin: 4px 0; line-height: 1.6; }
  .footer a { color: #6c63ff; text-decoration: none; }
  .divider { border: none; border-top: 1px solid #eee; margin: 24px 0; }
</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    {{#if store_logo}}<img src="{{store_logo}}" alt="{{store_name}}">{{/if}}
    <h1>{{store_name}}</h1>
  </div>
  <div class="body">
    ${content}
  </div>
  <div class="footer">
    ${footer}
    <p>{{copyright}}</p>
    <p>This message was sent by <a href="{{website_url}}">{{store_name}}</a>.</p>
  </div>
</div>
</body>
</html>`;

const DEFAULTS = {
  guest_order_claim: {
    subject: 'Link your guest orders to your account',
    bodyHtml: EMAIL_WRAPPER(`
      <h2>Confirm your guest orders</h2>
      <p>Use this secure link to attach eligible guest checkouts made with your verified account email.</p>
      <p>This link expires in {{expiry_minutes}} minutes and can be used once.</p>
      <a href="{{claim_url}}" class="btn">Link guest orders</a>
      <p>If you did not request this, you can ignore this email. Your orders will not change.</p>
    `),
    bodyText: 'Use this secure link to attach eligible guest checkouts to your account: {{claim_url}}\n\nIt expires in {{expiry_minutes}} minutes and can be used once. If you did not request this, ignore this email.',
  },
  order_placed: {
    subject: 'Order Confirmed — #{{order_number}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Thanks for your order, {{customer_name}}! 🎉</h2>
    <p>We've received your order and it's being processed. You'll get another email when it ships.</p>
    <div class="info-box">
      <p><strong>Order Number:</strong> {{order_number}}</p>
      <p><strong>Order Date:</strong> {{order_date}}</p>
      <p><strong>Payment Method:</strong> {{payment_method}}</p>
    </div>
    {{#if items}}
    <table class="items">
      <thead><tr><th>Product</th><th>Qty</th><th>Price</th></tr></thead>
      <tbody>
        {{#each items}}
        <tr>
          <td>{{this.name}}{{#if this.variant}}<br><small style="color:#999">{{this.variant}}</small>{{/if}}</td>
          <td>{{this.quantity}}</td>
          <td>{{this.price}}</td>
        </tr>
        {{/each}}
        <tr class="total-row"><td colspan="2">Total</td><td>{{order_total}}</td></tr>
      </tbody>
    </table>
    {{/if}}
    <a href="{{website_url}}/account/orders/{{order_id}}" class="btn">View Order</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">Need help? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, '<p>Questions? <a href="mailto:{{support_email}}">Contact Support</a></p>'),
    bodyText: 'Hi {{customer_name}},\n\nYour order #{{order_number}} has been confirmed! Total: {{order_total}}.\n\nView your order: {{website_url}}/account/orders/{{order_id}}\n\nThanks,\n{{store_name}}',
  },

  order_shipped: {
    subject: 'Your Order #{{order_number}} Has Shipped!',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Your order is on its way, {{customer_name}}!</h2>
    <p>Great news — your order has been shipped and is headed your way.</p>
    <div class="info-box">
      <p><strong>Order Number:</strong> {{order_number}}</p>
      {{#if tracking_number}}<p><strong>Tracking Number:</strong> {{tracking_number}}</p>{{/if}}
      {{#if courier}}<p><strong>Courier:</strong> {{courier}}</p>{{/if}}
    </div>
    {{#if tracking_url}}
    <a href="{{tracking_url}}" class="btn">Track Your Package</a>
    {{/if}}
    <a href="{{website_url}}/account/orders/{{order_id}}" class="btn" style="background:#444;margin-left:12px">View Order</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">Questions? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{customer_name}},\n\nYour order #{{order_number}} has shipped!\n\n{{#if tracking_number}}Tracking: {{tracking_number}}\n{{/if}}{{#if tracking_url}}Track your package: {{tracking_url}}\n{{/if}}View order: {{website_url}}/account/orders/{{order_id}}\n\n{{store_name}}',
  },

  order_delivered: {
    subject: 'Your Order #{{order_number}} Has Been Delivered',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Your order has arrived, {{customer_name}}! </h2>
    <p>Your order #{{order_number}} has been delivered. We hope you love it!</p>
    <a href="{{website_url}}/account/orders/{{order_id}}" class="btn">View Order</a>
    <hr class="divider">
    <p>Enjoyed your purchase? We'd love to hear from you. <a href="{{website_url}}/products">Leave a review</a></p>
    <p style="font-size:13px;color:#888">Need help? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{customer_name}},\n\nYour order #{{order_number}} has been delivered!\n\nView order: {{website_url}}/account/orders/{{order_id}}\n\n{{store_name}}',
  },

  order_out_for_delivery: {
    subject: 'Order #{{order_number}} Is Out for Delivery',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Your order is arriving soon, {{customer_name}}!</h2>
    <p>Order <strong>#{{order_number}}</strong> is out for delivery.</p>
    <a href="{{website_url}}/account/orders/{{order_id}}" class="btn">View Order</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">Need help? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{customer_name}},\n\nYour order #{{order_number}} is out for delivery.\n\nView order: {{website_url}}/account/orders/{{order_id}}\n\n{{store_name}}',
  },

  order_cancelled: {
    subject: 'Order #{{order_number}} Cancelled',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Your order has been cancelled</h2>
    <p>Hi {{customer_name}}, we're letting you know that order <strong>#{{order_number}}</strong> has been cancelled.</p>
    {{#if cancel_reason}}<div class="info-box"><p><strong>Reason:</strong> {{cancel_reason}}</p></div>{{/if}}
    <a href="{{website_url}}/products" class="btn">Continue Shopping</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">Questions? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{customer_name}},\n\nYour order #{{order_number}} has been cancelled.\n{{#if cancel_reason}}Reason: {{cancel_reason}}\n{{/if}}\n{{store_name}}',
  },

  order_refunded: {
    subject: 'Refund Processed for Order #{{order_number}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>{{#if refund_is_partial}}Partial refund{{else}}Refund{{/if}} processed</h2>
    <p>Hi {{customer_name}}, a refund of <strong>{{#if refund_amount_display}}{{refund_amount_display}}{{else}}{{refund_amount}}{{/if}}</strong> has been processed for order #{{order_number}}.</p>
    {{#if refund_reference}}<p><strong>Refund reference:</strong> {{refund_reference}}</p>{{/if}}
    <a href="{{website_url}}/account/orders/{{order_id}}" class="btn">View Order</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">Questions? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{customer_name}},\n\n{{#if refund_is_partial}}Partial refund{{else}}Refund{{/if}} of {{#if refund_amount_display}}{{refund_amount_display}}{{else}}{{refund_amount}}{{/if}} for order #{{order_number}} has been processed.\n{{#if refund_reference}}Refund reference: {{refund_reference}}\n{{/if}}{{#if order_url}}View order: {{order_url}}\n{{/if}}\n{{store_name}}',
  },

  payment_failed_customer: {
    subject: 'Payment failed for Order #{{order_number}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>We couldn't process your payment</h2>
    <p>Hi {{customer_name}}, payment for order <strong>#{{order_number}}</strong> could not be completed.</p>
    {{#if failure_reason}}<div class="info-box"><p><strong>Reason:</strong> {{failure_reason}}</p></div>{{/if}}
    <a href="{{website_url}}/payment/failure?orderId={{order_id}}" class="btn">Review Payment</a>
    <p style="font-size:13px;color:#888">Need help? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{customer_name}}, payment for order #{{order_number}} could not be completed. {{#if failure_reason}}Reason: {{failure_reason}}. {{/if}}Review payment: {{website_url}}/payment/failure?orderId={{order_id}}\n\n{{store_name}}',
  },

  welcome: {
    subject: 'Welcome to {{store_name}}!',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Welcome aboard, {{name}}!</h2>
    <p>Thanks for creating an account at <strong>{{store_name}}</strong>. We're thrilled to have you.</p>
    <p>Start browsing our latest products:</p>
    <a href="{{website_url}}/products" class="btn">Shop Now</a>
    <hr class="divider">
    <p>Need help? Reach us at <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{name}},\n\nWelcome to {{store_name}}! We\'re glad you\'re here.\n\nStart shopping: {{website_url}}/products\n\n{{store_name}}',
  },

  email_verification: {
    subject: 'Verify Your Email — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Please verify your email</h2>
    <p>Hi {{name}}, thanks for signing up. Click the button below to verify your email address and activate your account.</p>
    <a href="{{verify_url}}" class="btn">Verify Email</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">This link is valid for {{email_verification_duration}} from the time it was requested. If you didn't create an account, you can safely ignore this email.</p>
`, ''),
    bodyText: 'Hi {{name}},\n\nVerify your email: {{verify_url}}\n\nThis link is valid for {{email_verification_duration}} from the time it was requested.\n\n{{store_name}}',
  },

  password_reset: {
    subject: 'Reset Your Password — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Reset your password</h2>
    <p>Hi {{name}}, we received a request to reset your password. Click the button below to set a new one.</p>
    <a href="{{reset_url}}" class="btn">Reset Password</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">This link is valid for {{password_reset_duration}} from the time it was requested. If you didn't request a password reset, you can ignore this email.</p>
`, ''),
    bodyText: 'Hi {{name}},\n\nReset your password: {{reset_url}}\n\nThis link is valid for {{password_reset_duration}} from the time it was requested.\n\n{{store_name}}',
  },

  low_stock_alert: {
    subject: 'Low Stock Alert: {{productName}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Low Stock Alert ⚠️</h2>
    <p>The following product is running low on stock:</p>
    <div class="info-box">
      <p><strong>Product:</strong> {{productName}}</p>
      <p><strong>SKU:</strong> {{sku}}</p>
      <p><strong>Stock Remaining:</strong> {{stock}} units</p>
    </div>
    <a href="{{website_url}}/admin/products" class="btn">Manage Inventory</a>
`, ''),
    bodyText: 'Low stock alert: {{productName}} (SKU: {{sku}}) — {{stock}} units remaining.\n\nManage: {{website_url}}/admin/products\n\n{{store_name}}',
  },

  low_stock_admin: {
    subject: 'Low Stock Alert: {{productName}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Low Stock Alert ⚠️</h2>
    <p>The following product is running low on stock:</p>
    <div class="info-box">
      <p><strong>Product:</strong> {{productName}}</p>
      <p><strong>SKU:</strong> {{sku}}</p>
      <p><strong>Stock Remaining:</strong> {{stock}} units</p>
    </div>
    <a href="{{website_url}}/admin/products" class="btn">Manage Inventory</a>
`, ''),
    bodyText: 'Low stock alert: {{productName}} (SKU: {{sku}}) — {{stock}} units remaining.\n\nManage: {{website_url}}/admin/products\n\n{{store_name}}',
  },

  inventory_alert_digest: {
    subject: '{{#if isTest}}[Test] {{/if}}[{{store_name}}] Inventory alerts: {{alert_count}} items need attention',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>{{#if isTest}}Inventory alert test{{else}}Inventory needs attention{{/if}}</h2>
    {{#if isTest}}<p>This test confirms that inventory alert email delivery is configured.</p>{{else}}<p>{{alert_count}} published catalog item(s) need attention.</p>{{/if}}
    {{#if out_of_stock_count}}<h3>Out of stock ({{out_of_stock_count}})</h3>{{/if}}
    {{#each alerts}}
      <div class="info-box">
        <p><strong>{{product_name}}</strong>{{#if sku}} — SKU {{sku}}{{/if}}</p>
        <p>Status: {{status_label}} | Available: {{available_qty}} | Threshold: {{threshold}}</p>
        <p><a href="{{../website_url}}/admin/products/{{product_id}}/edit">Open inventory</a></p>
      </div>
    {{/each}}
    {{#unless isTest}}<p>Assign an owner and update the expected restock date in the admin dashboard. The dashboard shows current stock.</p>{{/unless}}
`, ''),
    bodyText: '{{#if isTest}}Test inventory alert email from {{store_name}}.{{else}}Inventory alert digest: {{alert_count}} items need attention.{{/if}}\n\n{{#each alerts}}- {{product_name}}{{#if sku}} ({{sku}}){{/if}}: {{status_label}}, {{available_qty}} available (threshold {{threshold}}). Manage: {{../website_url}}/admin/products/{{product_id}}/edit\n{{/each}}',
  },

  admin_new_order: {
    subject: '[{{store_name}}] New Order #{{order_number}} — {{order_total}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>New Order Received 🛍️</h2>
    <p>A new order has been placed on <strong>{{store_name}}</strong>.</p>
    <div class="info-box">
      <p><strong>Order Number:</strong> {{order_number}}</p>
      <p><strong>Customer:</strong> {{customer_name}} ({{customer_email}})</p>
      <p><strong>Order Date:</strong> {{order_date}}</p>
      <p><strong>Total:</strong> {{order_total}}</p>
    </div>
    <a href="{{website_url}}/admin/orders/{{order_id}}" class="btn">View Order in Admin</a>
`, ''),
    bodyText: 'New Order #{{order_number}} on {{store_name}}\n\nCustomer: {{customer_name}} <{{customer_email}}>\nDate: {{order_date}}\nTotal: {{order_total}}\n\nView: {{website_url}}/admin/orders/{{order_id}}',
  },

  admin_order_cancelled: {
    subject: '[{{store_name}}] Order #{{order_number}} Cancelled',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Order Cancelled 🛑</h2>
    <p>Order <strong>#{{order_number}}</strong> has been cancelled.</p>
    <div class="info-box">
      <p><strong>Customer:</strong> {{customer_name}} ({{customer_email}})</p>
      {{#if cancel_reason}}<p><strong>Reason:</strong> {{cancel_reason}}</p>{{/if}}
      {{#if refund_amount}}<p><strong>Refund:</strong> {{refund_amount}}</p>{{/if}}
    </div>
    <a href="{{website_url}}/admin/orders/{{order_id}}" class="btn">View Order</a>
`, ''),
    bodyText: 'Order #{{order_number}} cancelled on {{store_name}}\n\nCustomer: {{customer_name}}\n{{#if cancel_reason}}Reason: {{cancel_reason}}\n{{/if}}{{#if refund_amount}}Refund: {{refund_amount}}\n{{/if}}\nView: {{website_url}}/admin/orders/{{order_id}}',
  },

  admin_order_failed: {
    subject: '[{{store_name}}] Payment Failed — Order #{{order_number}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Payment Failed ⚠️</h2>
    <p>A payment has failed for order <strong>#{{order_number}}</strong>.</p>
    <div class="info-box">
      <p><strong>Customer:</strong> {{customer_name}} ({{customer_email}})</p>
      <p><strong>Failure Reason:</strong> {{failure_reason}}</p>
      <p><strong>Payment Method:</strong> {{payment_method}}</p>
      <p><strong>Amount:</strong> {{order_total}}</p>
    </div>
    <a href="{{website_url}}/admin/orders/{{order_id}}" class="btn">Review Order</a>
`, ''),
    bodyText: 'Payment Failed — Order #{{order_number}} on {{store_name}}\n\nCustomer: {{customer_name}} ({{customer_email}})\nFailure Reason: {{failure_reason}}\nPayment Method: {{payment_method}}\nAmount: {{order_total}}\n\nView: {{website_url}}/admin/orders/{{order_id}}',
  },

  new_enquiry_admin: {
    subject: '[{{store_name}}] New Enquiry Received',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>New Enquiry 📬</h2>
    <p>A new enquiry has been submitted on <strong>{{store_name}}</strong>.</p>
    <div class="info-box">
      <p><strong>Customer:</strong> {{customerName}} ({{customerEmail}})</p>
      <p><strong>Phone:</strong> {{customerPhone}}</p>
      <p><strong>Subject:</strong> {{productName}} {{#if productSku}}(SKU: {{productSku}}){{/if}}</p>
      {{#unless cartItems}}<p><strong>Quantity:</strong> {{quantity}}</p>{{/unless}}
    </div>
    {{#if cartItems}}
    <table class="items">
      <thead><tr><th>Product</th><th>Qty</th></tr></thead>
      <tbody>
        {{#each cartItems}}
        <tr>
          <td>{{this.product.name}}{{#if this.variant}}<br><small style="color:#999">{{this.variant.sku}}</small>{{/if}}</td>
          <td>{{this.quantity}}</td>
        </tr>
        {{/each}}
      </tbody>
    </table>
    {{/if}}
    <div class="info-box">
      <p><strong>Message:</strong></p>
      <p style="white-space: pre-wrap;">{{message}}</p>
    </div>
    <a href="{{website_url}}/admin/enquiries" class="btn">View Enquiries</a>
`, ''),
    bodyText: 'New Enquiry on {{store_name}}\n\nCustomer: {{customerName}} ({{customerEmail}})\nSubject: {{productName}}\n{{#if cartItems}}\nItems:\n{{#each cartItems}}- {{this.quantity}}x {{this.product.name}}\n{{/each}}{{/if}}\nMessage:\n{{message}}\n\nView: {{website_url}}/admin/enquiries',
  },

  new_enquiry_customer: {
    subject: 'We received your enquiry — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>We received your enquiry</h2>
    <p>Hi {{customerName}},</p>
    <p>Thank you for getting in touch with us about <strong>{{productName}}</strong>. Our team will review your message and get back to you shortly.</p>
    {{#if cartItems}}
    <table class="items">
      <thead><tr><th>Product</th><th>Qty</th></tr></thead>
      <tbody>
        {{#each cartItems}}
        <tr>
          <td>{{this.product.name}}{{#if this.variant}}<br><small style="color:#999">{{this.variant.sku}}</small>{{/if}}</td>
          <td>{{this.quantity}}</td>
        </tr>
        {{/each}}
      </tbody>
    </table>
    {{/if}}
    <div class="info-box">
      <p><strong>Your enquiry</strong></p>
      <p style="white-space: pre-wrap;">{{message}}</p>
    </div>
    <p>If you have any additional information to add, simply reply to this email.</p>
`, ''),
    bodyText: 'Hi {{customerName}},\n\nThank you for getting in touch! We have received your enquiry regarding {{productName}} and will get back to you shortly.\n\n{{#if cartItems}}Items:\n{{#each cartItems}}- {{this.quantity}}x {{this.product.name}}\n{{/each}}\n\n{{/if}}Your Message:\n{{message}}\n\n{{store_name}}',
  },

  enquiry_reply_customer: {
    subject: 'Re: Your Enquiry regarding {{productName}} — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Reply to your enquiry</h2>
    <p>Hi {{customerName}},</p>
    <p>Thank you for contacting us about <strong>{{productName}}</strong>. Here is a reply from our team:</p>
    <div class="info-box">
      <p><strong>Our reply</strong></p>
      <p style="white-space: pre-wrap;">{{replyMessage}}</p>
    </div>
    <hr class="divider">
    <div class="info-box">
      <p><strong>Your original enquiry</strong></p>
      <p style="white-space: pre-wrap;">{{message}}</p>
    </div>
    <p>If you have any further questions, simply reply to this email.</p>
`, ''),
    bodyText: 'Hi {{customerName}},\n\n{{replyMessage}}\n\n---\nYour original message:\n{{message}}\n\n{{store_name}}',
  },

  new_login_alert: {
    subject: 'New login to your account — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>New Login Detected ⚠️</h2>
    <p>Hi {{name}},</p>
    <p>We detected a new login to your account on <strong>{{store_name}}</strong>.</p>
    <div class="info-box">
      <p><strong>Device / Browser:</strong> {{device}}</p>
      <p><strong>IP Address:</strong> {{ip}}</p>
      <p><strong>Time:</strong> {{time}}</p>
    </div>
    <p>If this was you, you can safely ignore this email.</p>
    <p><strong>If you did not log in</strong>, please change your password immediately and review your account security.</p>
    <a href="{{website_url}}/forgot-password" class="btn">Secure Your Account</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">Need help? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{name}},\n\nNew login detected to your account:\nDevice: {{device}}\nIP: {{ip}}\nTime: {{time}}\n\nIf this was not you, change your password immediately: {{website_url}}/forgot-password\n\n{{store_name}}',
  },

  account_deletion_scheduled: {
    subject: 'Your account is scheduled for deletion — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Account Scheduled for Deletion ⚠️</h2>
    <p>Hi {{name}},</p>
    <p>Your account on <strong>{{store_name}}</strong> is scheduled for permanent deletion.</p>
    <div class="info-box">
      <p><strong>Deletion Date:</strong> {{deletion_date}}</p>
    </div>
    <p>All your account data, order history, and preferences will be permanently removed.</p>
    <p>If you changed your mind, you can cancel the deletion anytime before that date:</p>
    <a href="{{cancel_url}}" class="btn">Cancel Deletion</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">Need help? <a href="mailto:{{support_email}}">{{support_email}}</a></p>
`, ''),
    bodyText: 'Hi {{name}},\n\nYour account is scheduled for permanent deletion on {{deletion_date}}.\n\nTo cancel: {{cancel_url}}\n\n{{store_name}}',
  },

  email_change_verification: {
    subject: 'Confirm your new email address — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`
    <h2>Confirm Your New Email ✉️</h2>
    <p>Hi {{name}},</p>
    <p>Please click the button below to confirm this as your new email address for <strong>{{store_name}}</strong>.</p>
    <div class="info-box">
      <p>This link is valid for {{email_change_verification_duration}} from the time it was requested.</p>
    </div>
    <a href="{{verify_url}}" class="btn">Confirm Email Address</a>
    <hr class="divider">
    <p style="font-size:13px;color:#888">If you did not request this change, you can safely ignore this email.</p>
`, ''),
    bodyText: 'Hi {{name}},\n\nConfirm your new email: {{verify_url}}\n\nThis link is valid for {{email_change_verification_duration}} from the time it was requested.\n\n{{store_name}}',
  },
};

const TEMPLATE_VARIABLES = {
  guest_order_claim: ['customer_name','claim_url','expiry_minutes','website_url','store_name','support_email','store_logo','copyright','current_year'],
  order_placed:      ['customer_name','order_number','order_date','order_id','order_total','order_subtotal','shipping_total','tax_total','discount_total','payment_method','items','website_url','store_name','support_email','store_logo','copyright','current_year'],
  order_shipped:     ['customer_name','order_number','order_id','tracking_number','tracking_url','courier','items','order_total','website_url','store_name','support_email','store_logo','copyright','current_year'],
  order_delivered:   ['customer_name','order_number','order_id','items','order_total','website_url','store_name','support_email','store_logo','copyright','current_year'],
  order_out_for_delivery: ['customer_name','order_number','order_id','items','order_total','website_url','store_name','support_email','store_logo','copyright','current_year'],
  order_cancelled:   ['customer_name','order_number','cancel_reason','refund_amount','items','order_total','website_url','store_name','support_email','store_logo','copyright','current_year'],
  order_refunded:    ['customer_name','order_number','order_id','refund_amount','items','order_total','website_url','store_name','support_email','store_logo','copyright','current_year'],
  payment_failed_customer: ['customer_name','order_number','order_id','failure_reason','website_url','store_name','support_email','store_logo','copyright','current_year'],
  welcome:           ['name','website_url','store_name','support_email','store_logo','copyright','current_year'],
  email_verification:['name','verify_url','store_name','support_email','store_logo','copyright','current_year'],
  password_reset:    ['name','reset_url','store_name','support_email','store_logo','copyright','current_year'],
  low_stock_alert:   ['productName','sku','stock','website_url','store_name','support_email','store_logo','copyright','current_year'],
  low_stock_admin:   ['productName','sku','stock','website_url','store_name','support_email','store_logo','copyright','current_year'],
  inventory_alert_digest: ['alerts','alert_count','out_of_stock_count','isTest','website_url','store_name','support_email','store_logo','copyright','current_year'],
  admin_new_order:      ['customer_name','customer_email','order_number','order_date','order_id','order_total','order_subtotal','shipping_total','tax_total','discount_total','payment_method','items','website_url','store_name','support_email','store_logo','copyright','current_year'],
  admin_order_cancelled:['customer_name','customer_email','order_number','order_id','cancel_reason','refund_amount','items','order_total','website_url','store_name','support_email','store_logo','copyright','current_year'],
  admin_order_failed:   ['customer_name','customer_email','order_number','order_date','order_id','order_total','payment_method','failure_reason','items','website_url','store_name','support_email','store_logo','copyright','current_year'],
  new_enquiry_admin:    ['customerName','customerEmail','customerPhone','productName','productSku','quantity','cartItems','message','website_url','store_name','support_email','store_logo','copyright','current_year'],
  new_enquiry_customer: ['customerName','productName','cartItems','message','website_url','store_name','support_email','store_logo','copyright','current_year'],
  enquiry_reply_customer: ['customerName','productName','message','replyMessage','website_url','store_name','support_email','store_logo','copyright','current_year'],
  new_login_alert: ['name', 'device', 'ip', 'time', 'website_url', 'store_name', 'support_email', 'store_logo', 'copyright', 'current_year'],
  account_deletion_scheduled: ['name', 'deletion_date', 'cancel_url', 'website_url', 'store_name', 'support_email', 'store_logo', 'copyright', 'current_year'],
  email_change_verification: ['name', 'verify_url', 'website_url', 'store_name', 'support_email', 'store_logo', 'copyright', 'current_year'],
};

const SAMPLE_VARIABLES = {
  contact_name: 'Jane Doe',
  contact_email: 'jane@example.com',
  contact_phone: '+919876543210',
  contact_message: 'Hello, I would like to learn more about your seeds.\nPlease contact me with more information.',
  claim_url: 'https://store.example.com/account/orders/link-guest?token=sample-token',
  expiry_minutes: 30,
  customer_name: 'Jane Doe',
  customer_email: 'jane@example.com',
  name: 'Jane Doe',
  customerName: 'Jane Doe',
  customerEmail: 'jane@example.com',
  customerPhone: '123-456-7890',
  message: 'I am interested in buying this product in bulk. Do you offer any discounts?',
  replyMessage: 'Thanks for reaching out! Yes, we offer a 15% discount on orders of 10 or more. Let me know how many you need.',
  order_number: 'ORD-2024-00123',
  order_date: new Date().toLocaleDateString(),
  order_id: 'preview-id',
  order_total: '₹1,249.00',
  order_subtotal: '₹1,099.00',
  shipping_total: '₹99.00',
  tax_total: '₹51.00',
  discount_total: null,
  payment_method: 'Credit Card',
  refund_amount: '₹1,249.00',
  refund_amount_display: '₹250.00',
  refund_is_partial: true,
  refund_reference: 'sample-refund-reference',
  cancel_reason: 'Customer requested cancellation',
  failure_reason: 'Insufficient funds',
  tracking_number: 'TRK123456789',
  tracking_url: '#',
  courier: 'FedEx',
  verify_url: '#verify',
  reset_url: '#reset',
  productName: 'Wireless Headphones Pro',
  productSku: 'WHP-001',
  sku: 'WHP-001',
  stock: 3,
  alert_count: 2,
  out_of_stock_count: 1,
  isTest: false,
  alerts: [{ product_id: 'preview-id', product_name: 'Seed pack', sku: 'SEED-OUT', severity: 'out_of_stock', status_label: 'Out of stock', available_qty: 0, threshold: 10 }],
  quantity: 1,
  website_url: 'http://localhost:3000',
  support_email: 'support@example.com',
  store_logo: null,
  current_year: new Date().getFullYear(),
  device: 'Chrome on macOS (Desktop)',
  ip: '192.168.1.1',
  time: new Date().toLocaleString(),
  deletion_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toLocaleDateString(),
  cancel_url: 'http://localhost:3000/account/cancel-deletion?token=sample-token',
  items: [
    { name: 'Wireless Headphones Pro', variant: 'Color: Black', quantity: 1, price: '₹899.00', subtotal: '₹899.00' },
    { name: 'USB-C Cable 2m', variant: null, quantity: 2, price: '₹100.00', subtotal: '₹200.00' },
  ],
  cartItems: [
    { product: { name: 'Wireless Headphones Pro' }, variant: { sku: 'WHP-BLK-01' }, quantity: 1 },
    { product: { name: 'USB-C Cable 2m' }, variant: null, quantity: 2 },
  ],
};

const lifecycleDefaults = require('./notification.lifecycleDefaults');
Object.assign(DEFAULTS, lifecycleDefaults.buildDefaults(EMAIL_WRAPPER));
Object.assign(TEMPLATE_VARIABLES, lifecycleDefaults.TEMPLATE_VARIABLES);
Object.assign(SAMPLE_VARIABLES, { request_type: 'return', reason: 'Item did not fit', status_label: 'approved', resolution_notes: 'Follow the pickup instructions in your order.', new_email: 'new@example.com', setup_url: '#setup', enquiry_id: 'preview-enquiry', unsubscribe_url: '#unsubscribe', campaign_subject: 'Latest store updates', campaign_message: 'Explore our newest products and offers.' });
for (const [outcome, message] of [
  ['converted', 'Thank you for choosing us. Your enquiry regarding {{productName}} has been completed.'],
  ['lost', 'Your enquiry regarding {{productName}} has been closed. If you need further assistance or would like to discuss it again, please contact us.'],
]) {
  const name = `enquiry_closed_${outcome}_customer`;
  DEFAULTS[name] = {
    subject: 'Update on your enquiry regarding {{productName}} — {{store_name}}',
    bodyHtml: EMAIL_WRAPPER(`<h2>Enquiry update</h2><p>Hi {{customerName}},</p><p>${message}</p><p>If you have any questions, reply to this email.</p>`),
    bodyText: `Hi {{customerName}},\n\n${message}\n\nIf you have any questions, reply to this email.\n{{store_name}}`,
  };
  TEMPLATE_VARIABLES[name] = ['customerName', 'productName', 'message', 'status_label', 'enquiry_id', 'store_name', 'website_url', 'support_email'];
}
const customerOrderTemplates = ['order_placed', 'order_shipped', 'order_delivered', 'order_out_for_delivery', 'order_cancelled', 'order_refunded', 'payment_failed_customer'];
for (const name of customerOrderTemplates) {
  const template = DEFAULTS[name];
  template.bodyHtml = template.bodyHtml
    .replace(/<a href="\{\{website_url\}\}\/account\/orders\/\{\{order_id\}\}"[^>]*>View Order<\/a>/g,
      '{{#if order_url}}<a href="{{order_url}}" class="btn">View Order</a>{{/if}}')
    .replace(/<p[^>]*>[^<]*<a href="mailto:\{\{support_email\}\}">[^<]*<\/a><\/p>/g,
      '{{#if support_email}}$&{{/if}}')
    .replace('{{website_url}}/payment/failure?orderId={{order_id}}', '{{payment_recovery_url}}');
  template.bodyText = template.bodyText
    .replace(/View (?:your )?order: \{\{website_url\}\}\/account\/orders\/\{\{order_id\}\}/g,
      '{{#if order_url}}View order: {{order_url}}{{/if}}')
    .replace('{{website_url}}/payment/failure?orderId={{order_id}}', '{{payment_recovery_url}}');
  if (name !== 'order_cancelled' && name !== 'payment_failed_customer') TEMPLATE_VARIABLES[name].push('order_url');
}
for (const name of ['admin_new_order', 'admin_order_cancelled', 'admin_order_failed']) {
  for (const field of ['bodyHtml', 'bodyText']) {
    DEFAULTS[name][field] = DEFAULTS[name][field].replace('{{website_url}}/admin/orders/{{order_id}}', '{{admin_order_url}}');
  }
  TEMPLATE_VARIABLES[name].push('admin_order_url');
}
TEMPLATE_VARIABLES.payment_failed_customer.push('payment_recovery_url');
TEMPLATE_VARIABLES.order_refunded.push('refund_amount_display', 'refund_reference', 'refund_is_partial');
TEMPLATE_VARIABLES.password_reset.push('password_reset_duration');
TEMPLATE_VARIABLES.email_verification.push('email_verification_duration');
TEMPLATE_VARIABLES.email_change_verification.push('email_change_verification_duration');

for (const name of ['support_verify', 'support_access', 'support_received', 'support_reply']) {
  TEMPLATE_VARIABLES[name] = ['thread_url'];
}
SAMPLE_VARIABLES.thread_url = '#support';

module.exports = { DEFAULTS, TEMPLATE_VARIABLES, SAMPLE_VARIABLES };
