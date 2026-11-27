import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

interface OrderEmailDetails {
  itemName: string;
  deliveryDate: string;
  deliveryAddress: string;
  customerName?: string;
  vendorName?: string;
}

export const sendOrderStatusEmail = async (
  to: string,
  orderDetails: OrderEmailDetails,
  status: 'accepted' | 'rejected'
): Promise<void> => {
  const subject =
    status === 'accepted'
      ? `✅ Your PizzaHub order has been accepted!`
      : `❌ Your PizzaHub order has been rejected`;

  const statusMessage =
    status === 'accepted'
      ? `Great news! Your order for <strong>${orderDetails.itemName}</strong> has been accepted by the vendor.`
      : `Unfortunately, your order for <strong>${orderDetails.itemName}</strong> has been rejected by the vendor.`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <h1 style="color: #e53e3e;">🍕 PizzaHub</h1>
      <h2>Order Status Update</h2>
      <p>${statusMessage}</p>
      <div style="background: #f7fafc; padding: 15px; border-radius: 8px; margin: 20px 0;">
        <p><strong>Item:</strong> ${orderDetails.itemName}</p>
        <p><strong>Delivery Date:</strong> ${orderDetails.deliveryDate}</p>
        <p><strong>Delivery Address:</strong> ${orderDetails.deliveryAddress}</p>
      </div>
      ${
        status === 'accepted'
          ? '<p>Your order is being prepared. Stay tuned for updates!</p>'
          : '<p>You can browse other items and place a new order.</p>'
      }
      <p style="color: #718096; font-size: 12px; margin-top: 30px;">
        This is an automated email from PizzaHub. Please do not reply.
      </p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"PizzaHub" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      html,
    });
    console.log(`Order status email sent to ${to}`);
  } catch (error) {
    console.error('Failed to send order status email:', error);
  }
};
