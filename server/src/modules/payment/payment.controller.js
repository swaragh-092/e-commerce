'use strict';
const PaymentService = require('./payment.service');
const BankOfferService = require('./bankOffer.service');
const AppError = require('../../utils/AppError');
const { success } = require('../../utils/response');

const createOrder = async (req, res, next) => {
    try {
        const result = await PaymentService.createOrder(req.user.id, req.validated.orderId);
        return success(res, result);
    } catch (err) { next(err); }
};

const verifyPayment = async (req, res, next) => {
    try {
        const result = await PaymentService.verifyPayment(req.user.id, req.params.orderId, req.body);
        return success(res, result);
    } catch (err) { next(err); }
};

const handleWebhook = async (req, res, next) => {
    try {
        const signature = req.headers['x-razorpay-signature'];
        // Pass raw bytes through: service verifies HMAC over the exact raw
        // body Razorpay signed. Pre-parsing + JSON.stringify breaks this.
        const result = await PaymentService.handleWebhook(req.body, signature);
        return success(res, result, 'Webhook processed');
    } catch (err) { next(err); }
};

const handleCashfreeWebhook = async (req, res, next) => {
    try {
        const result = await PaymentService.handleCashfreeWebhook(req.body, req.headers);
        return success(res, result, 'Cashfree webhook processed');
    } catch (err) { next(err); }
};


const handleStripeWebhook = async (req, res, next) => {
    try {
        const signature = req.headers['stripe-signature'];
        const result = await PaymentService.handleStripeWebhook(req.body, signature);
        return success(res, result, 'Stripe webhook processed');
    } catch (err) { next(err); }
};

const handlePayUReturn = async (req, res, next) => {
    try {
        const result = await PaymentService.handlePayUReturn(req.body);
        const appUrl = process.env.CLIENT_URL?.split(',')[0] || process.env.APP_URL || 'http://localhost:3000';
        if (result.success && result.orderId) {
            res.redirect(`${appUrl}/payment/success?orderId=${result.orderId}`);
        } else if (result.orderId) {
            res.redirect(`${appUrl}/payment/failure?orderId=${result.orderId}&status=${result.status || 'failed'}`);
        } else {
            res.redirect(`${appUrl}/payment/failure`);
        }
    } catch (err) { 
        console.error(err);
        const appUrl = process.env.CLIENT_URL?.split(',')[0] || process.env.APP_URL || 'http://localhost:3000';
        res.redirect(`${appUrl}/payment/failure`);
    }
};

const markFailed = async (req, res, next) => {
    try {
        const { Order } = require('../index');
        const order = await Order.findOne({ where: { id: req.params.orderId, userId: req.user.id } });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
        const result = await PaymentService.markPaymentFailed({
            orderId: order.id,
            provider: order.paymentMethod,
            reason: req.validated?.reason || req.body?.reason || 'customer aborted payment',
        });
        return success(res, result, 'Payment marked as failed');
    } catch (err) { next(err); }
};

const confirmCodPayment = async (req, res, next) => {
    try {
        const result = await PaymentService.confirmCodPayment(req.user.id, req.params.orderId, req.body || {});
        return success(res, result, 'COD payment confirmed');
    } catch (err) { next(err); }
};

const getGatewayStatuses = async (req, res, next) => {
    try {
        const gateways = await PaymentService.getGatewayStatuses();
        return success(res, gateways);
    } catch (err) { next(err); }
};

const verifySavedRazorpay = async (req, res, next) => {
    try {
        return success(res, await PaymentService.verifySavedRazorpay());
    } catch (err) { next(err); }
};

const saveGatewayCredentials = async (req, res, next) => {
    try {
        const { id } = req.params;
        const result = await PaymentService.saveGatewayCredentials(id, req.body, req.user.id);
        return success(res, result, 'Gateway credentials saved');
    } catch (err) { next(err); }
};

const listBankOffers = async (req, res, next) => {
    try {
        return success(res, await BankOfferService.list(req.params.id));
    } catch (err) { next(err); }
};

const saveBankOffer = async (req, res, next) => {
    try {
        if (req.params.id === 'razorpay' && !/^offer_[A-Za-z0-9]+$/.test(req.validated.offerId)) {
            throw new AppError('VALIDATION_ERROR', 400, 'Enter a Razorpay offer ID that starts with offer_.');
        }
        return success(res, await BankOfferService.save(req.params.id, req.validated, req.user.id));
    } catch (err) { next(err); }
};

const resolveBankOfferReview = async (req, res, next) => {
    try {
        return success(res, await PaymentService.resolveBankOfferReview(req.params.orderId, req.user.id));
    } catch (err) { next(err); }
};

module.exports = { verifySavedRazorpay, createOrder, verifyPayment, markFailed, handleWebhook, handleCashfreeWebhook, handleStripeWebhook, handlePayUReturn, confirmCodPayment, getGatewayStatuses, saveGatewayCredentials, listBankOffers, saveBankOffer, resolveBankOfferReview };
