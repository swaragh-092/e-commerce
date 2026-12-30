// Run in a fresh Node process from the reviewed server directory.
// Synthetic inputs. Stub persistence and all carrier transport in memory.
'use strict';
const assert = require('node:assert/strict');
const load = require('node:module').createRequire(process.cwd() + '/package.json');
const db = load('./src/modules');
db.sequelize.query = async () => { throw Error('Unexpected database access'); };
const shipping = load('./src/modules/shipping/shipping.service');
const orders = load('./src/modules/order/order.service');
const Carrier = load('./src/modules/shipping/providers/shiprocket.provider');
const events = load('./src/modules/shipping/shipping.webhook.service');
const adapter = new Carrier({ code: 'shiprocket', settings: {} });
const rows = { pricingMode:'standard', method:'flat_rate', flatRate:50, warehousePincode:'400001',
    blockedPincodes:'400002', packageProfiles:[{id:'box',name:'Box',lengthCm:20,breadthCm:20,heightCm:20,
        maxItems:10,emptyWeightGrams:10,maxContentsWeightGrams:5000}] };
const provider = {id:'test',enabled:true,code:'shiprocket',settings:{},supportsCod:true};
const address = {id:'addr',fullName:'Test Buyer',city:'Mumbai',state:'Maharashtra',country:'India',
    postalCode:'400002',addressLine1:'Test Address',phone:'9000000000',email:'test@example.com'};
db.Setting.findAll = async () => Object.entries(rows).map(([key,value])=>({group:'shipping',key,value}));
db.ShippingProvider.findOne = db.ShippingProvider.findByPk = async () => provider;
db.Address.findOne = async () => address;
db.Product.findByPk = async () => ({id:'p',name:'Sample',price:1000,requiresShipping:true,
    weightGrams:100,lengthCm:10,breadthCm:10,heightCm:10});
let saved;
db.ShippingQuote.findOne = async () => saved;
db.ShippingQuote.create = async data => saved = {...data,id:'q'};
Carrier.prototype._request = async () => { throw Error('Unexpected carrier access'); };
const liveLookup = Carrier.prototype.getServiceability;
Carrier.prototype.getServiceability = async () => ({serviceable:true,codAvailable:true,rate:80});
async function main() {
    for (const [label, code] of [['DELIVERED',7],['UNDELIVERED',21],['PARTIAL_DELIVERED',23],
        ['CANCELLATION_REQUESTED',16],['PICKUP_ERROR',13],['PICKUP_SCHEDULED',3],['RTO_DELIVERED',10]]) {
        adapter._request = async () => ({data:{tracking_data:{shipment_status:code}}});
        const hook = await adapter.handleWebhook({awb:'A',current_status:label});
        assert.equal(hook.status, (await adapter.getTracking({awbCode:'A'})).status, label);
    }
    adapter._request = async () => ({status:200,data:{success:'false'}});
    assert.equal((await adapter.cancelShipment({awbCode:'A'})).success, false);
    const request = {shippingAddressId:'addr',paymentMethod:'razorpay',checkoutSessionId:'cart',buyNowItem:{productId:'p',quantity:1}};
    await assert.rejects(shipping.validateQuoteForOrder('user',request), {code:'SHIPPING_UNAVAILABLE'});
    await assert.rejects(shipping.validateQuoteForOrder('user',{...request,shippingQuoteId:'q'}), {code:'SHIPPING_UNAVAILABLE'});
    rows.blockedPincodes = '';
    rows.packageProfiles = [{...rows.packageProfiles[0],lengthCm:10,breadthCm:10,heightCm:10}];
    provider.maxWeightKg = 1;
    for (const packingMode of ['standard','separate']) {
        saved = null;
        db.Product.findByPk = async () => ({id:'p',name:'Sample',price:1000,requiresShipping:true,
            weightGrams:600,lengthCm:2,breadthCm:2,heightCm:2,packingMode});
        const q=await shipping.createQuote('user',{...request,buyNowItem:{productId:'p',quantity:2}});
        assert.equal(q.serviceable, true);
        assert.deepEqual(q.parcelPlan.map(p=>p.chargeableWeightGrams), [1000,1000]);
    }
    saved=null;
    provider.maxHeightCm=5;
    provider.maxBreadthCm=5;
    provider.maxLengthCm=20;
    const dims=await shipping.createQuote('user',request);
    assert.equal(dims.serviceable, false);
    const amounts = orders.calculateShipmentAmounts({order:{paymentMethod:'cod',subtotal:100,total:0,discountAmount:100},
        parcelItems:[{unitPrice:100,quantity:1}],isFinalShipment:true});
    adapter._credentials = {email:'placeholder',password:'placeholder'};
    adapter.checkShipmentExists = async () => null;
    adapter._request = async request => {
        assert.equal(request.data.order_total, 0);
        throw Error('Offline capture complete');
    };
    try { await adapter.createShipment({order:{...amounts,paymentMethod:'cod',createdAt:new Date(),orderNumber:'sample'},
        shipment:{actualWeightGrams:100,lengthCm:10,breadthCm:10,heightCm:10},address,
        items:[{unitPrice:100,quantity:1,snapshotName:'Sample'}]}); }
    catch(e) { if(e.message!=='Offline capture complete') throw e; }

    db.sequelize.transaction = async fn => fn({LOCK:{UPDATE:'UPDATE'}});
    Carrier.prototype.verifyWebhookSignature = async () => true;
    const row = (id) => ({id,awb:id,status:'in_transit',statusHistory:[],async update(data){Object.assign(this,data);}});
    let shipment=row('A');
    db.Shipment.findOne = async () => shipment;
    const seen = new Set();
    db.ShipmentEvent.findOne = async ({where}) => seen.has(where.providerEventId);
    db.ShipmentEvent.create = async event => {seen.add(event.providerEventId);};
    for (const [awb,status,id] of [['A','UNDELIVERED',21],['A','OUT_FOR_DELIVERY',17],['B','UNDELIVERED',21]]) {
        if (shipment.awb !== awb) shipment=row(awb);
        const result=await events.processWebhook('shiprocket',{awb,current_status:status,sr_status_id:id});
        assert.equal(result.duplicate,undefined);
        assert.equal(shipment.status,status === 'UNDELIVERED' ? 'delivery_failed' : 'out_for_delivery');
    }
    db.Order.findByPk = async () => ({id:'order'});
    db.Shipment.findByPk = async () => shipment;
    db.ShippingOperation.findOne = async () => null;
    shipment = {...row('C'),status:'packed',providerId:provider.id,providerState:'completed'};
    Carrier.prototype.cancelShipment = async () => ({success:false,message:'Rejected'});
    await assert.rejects(orders.updateShipmentStatus('order','C',{status:'cancelled'},'staff'), {code:'SHIPPING_CANCEL_FAILED'});
    assert.equal(shipment.providerState,'completed');
    Carrier.prototype.cancelShipment = async () => ({success:false,outcome:'unknown'});
    await assert.rejects(orders.updateShipmentStatus('order','C',{status:'cancelled'},'staff'),
        {code:'SHIPPING_CANCEL_UNCONFIRMED'});
    assert.equal(shipment.providerState,'cancelling');
    await assert.rejects(orders.updateShipmentStatus('order','C',{status:'cancelled'},'staff'), {code:'CONFLICT'});
    const input={pincode:'400002',pickupPincode:'400001',paymentMode:'cod',weightGrams:500};
    adapter._request = async () => ({data:{data:{available_courier_companies:[
        {courier_company_id:1,is_recommended:true,cod:0,rate:50},
        {courier_company_id:2,cod:1,rate:70},
    ]}}});
    const selected = await liveLookup.call(adapter,input);
    const pinned = await liveLookup.call(adapter,{...input,courierCompanyId:selected.courierCompanyId});
    assert.equal(selected.courierCompanyId,2);
    assert.equal(selected.rate,70);
    assert.equal(pinned.codAvailable,true);
    const {canCloseOrder}=load('./src/utils/orderWorkflow');
    for (const statuses of [['delivered','rto'],['rto']]) {
        const aggregate = orders.deriveQuantityAwareOrderShippingStatus([{id:'line',quantity:2}],
            statuses.map(status=>({status,items:[{orderItemId:'line',quantity:1}]})));
        assert.equal(canCloseOrder({
            order:{paymentMethod:'cod'},payment:{status:'pending_cod',provider:'cod'},orderShippingStatus:aggregate}), false);
    }
    const line = status => ({status,items:[{orderItemId:'b',quantity:1}]});
    const lines = [{id:'a',quantity:1},{id:'b',quantity:1}];
    assert.equal(orders.deriveQuantityAwareOrderShippingStatus(lines, [
        {status:'delivered',items:[{orderItemId:'a',quantity:2}]}, line('rto'),
    ]), 'partially_rto');
    assert.equal(canCloseOrder({
        order:{paymentMethod:'cod'}, payment:{provider:'cod',status:'paid_cod'}, orderShippingStatus:'rto',
    }), false);
    // Hold distinct cold lookups open without a network request.
    Carrier.clearServiceabilityCache();
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    adapter._request=async()=>{ await gate; return {data:{data:{available_courier_companies:[{cod:1,rate:60}]}}}; };
    const pending=Array.from({length:13},(_,index)=>liveLookup.call(adapter,{...input,declaredValue:100+index}));
    release();
    const batch=await Promise.allSettled(pending);
    console.log('13 distinct lookups',batch.filter(r=>r.status==='fulfilled').length,'completed',
        batch.filter(r=>r.status==='rejected').map(r=>r.reason.code));
    const {planParcels}=load('./src/modules/shipping/shipping.packages');
    let checked=0;
    for (const side of [3,4,5,6,7,9]) {
        for (const qty of [1,2,3,7,10,11,21]) {
            const box={...rows.packageProfiles[0],lengthCm:10,breadthCm:10,heightCm:10};
            const item={productId:'test',lengthCm:side,breadthCm:side,heightCm:side,quantity:qty,weightGrams:100};
            const parcels=planParcels([item],[box]);
            const limit=Math.min(box.maxItems, Math.floor(10/side)**3);
            const units=parcels.map(p=>p.items.reduce((sum,item)=>sum+item.quantity,0));
            if (units.some(u=>u>limit) || units.reduce((sum,n)=>sum+n,0)!==qty) throw Error('Cube capacity or quantity mismatch');
            checked++;
        }
    }
    console.log('Cube count and capacity examples passed',checked);
    let sums=0;
    for(const price of [1.01,10,99.99,1000]) for(const units of [2,3,7]) for(const fraction of [0,0.33,0.99,1]) {
        const subtotal=Number((price*units).toFixed(2));
        const discountAmount=Number((subtotal*fraction).toFixed(2));
        const total=Number((subtotal-discountAmount+50).toFixed(2));
        const order={subtotal,discountAmount,total,paymentMethod:'cod',shippingCost:50};
        let allocated=0;
        for(let i=0;i<units;i++){
            allocated+=orders.calculateShipmentAmounts({order,parcelItems:[{unitPrice:price,quantity:1}],
                allocateOrderShipping:i===0,priorAllocatedTotal:allocated,isFinalShipment:i===units-1}).total;
        }
        if(Math.round(allocated*100)!==Math.round(total*100)) throw Error('Split COD mismatch');
        sums++;
    }
    console.log('Internal COD allocation sums passed',sums);
    for (const count of [1,10,50]) {
        const boxes=Array.from({length:count},(_,i)=>({...rows.packageProfiles[0],id:String(i),lengthCm:20+i}));
        const items=[{productId:'a',lengthCm:6,breadthCm:6,heightCm:6,weightGrams:100,quantity:100,packingMode:'separate'}];
        const timings=[];
        for (let i=0;i<7;i++) {
            const start=performance.now();
            const planned=planParcels(items,boxes);
            if (planned.length!==100) throw Error('Parcel count mismatch');
            timings.push(performance.now()-start);
        }
        console.log('100 separate units',count,'profiles, median ms',timings.sort((a,b)=>a-b)[3].toFixed(2));
    }
}
main().catch(error => {console.error(error.message);process.exitCode=1;});
