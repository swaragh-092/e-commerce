// Run from a snapshot's server/ directory. No database or carrier required.
'use strict';
const load = require('node:module').createRequire(process.cwd() + '/package.json');
const { planParcels, validatePackageProfiles } = load('./src/modules/shipping/shipping.packages');
const assert = require('node:assert/strict');
function dimensions([lengthCm,breadthCm,heightCm]) { return {lengthCm,breadthCm,heightCm}; }
const box = (sides,extra={}) => ({id:'box',name:'Sample',...dimensions(sides),
    emptyWeightGrams:10,maxContentsWeightGrams:5000,maxItems:20,...extra});
const unit = (sides,extra={}) => ({productId:'a',quantity:1,weightGrams:100,...dimensions(sides),...extra});
const cube = box([10,10,10]);
const count = (items,boxes=[cube]) => planParcels(items,boxes).length;

// An exact independent check for two rotatable rectangular solids in a cube.
// Both must fit separately. On at least one axis their projections must be
// disjoint, so the sum of their shortest sides must be at most the cube side.
// That condition is sufficient too: orient those sides along the same axis.
const shapes=[];
for(let a=2;a<=10;a++) for(let b=a;b<=10;b++) for(let c=b;c<=10;c++) shapes.push([a,b,c]);
let pairs=0, fit=0, missed=0, impossible=0, example;
for(const [index,a] of shapes.entries()) for(const b of shapes.slice(index)) {
    pairs++;
    const feasible = a[0]+b[0]<=10;
    if(feasible) fit++;
    const together=count([unit(a),unit(b,{productId:'b'})])===1;
    if(!feasible && together) impossible++;
    if(feasible && !together) {
        missed++;
        if(!example && a[0]>=3 && b[0]>=3 && a[0]+b[0]<=9 && a[2]<10 && b[2]<10) example=[a,b];
    }
}
assert.equal(missed + impossible, 0);
console.log({shapes:shapes.length,pairs,fit,missed,impossible,example});
const small=unit([2,2,2]);
const pair={...small,quantity:2};
assert.equal(count([unit([10,7,3])],[box([3,10,7])]),1);
assert.equal(count([pair],[{...cube,maxItems:1}]),2);
assert.equal(count([pair],[{...cube,maxContentsWeightGrams:199}]),2);
assert.equal(count([pair],[{...cube,maxContentsWeightGrams:200}]),1);
assert.equal(count([{...pair,packingMode:'separate'}, {...small,productId:'b'}]),3);
assert.equal(count([{...small,mixGroup:'a'},{...small,productId:'b',mixGroup:'b'}]),2);
assert.equal(count([{...small,mixGroup:'a'},{...small,productId:'b',mixGroup:' A '}]),1);
assert.equal(count([{...small,requiresShipping:false}]),0);
assert.equal(count([small,{...small,productId:'b',requiresShipping:false}]),1);
assert.throws(()=>count([small],[{...cube,enabled:false}]));
assert.throws(()=>count([small],[{...cube,innerLengthCm:9}]));
assert.throws(()=>count([small],[{...cube,innerLengthCm:11,innerBreadthCm:9,innerHeightCm:9}]));
assert.throws(()=>count([{...small,weightGrams:0}]));
assert.throws(()=>count([{...small,heightCm:undefined}]));
assert.equal(count([unit([6,6,6],{quantity:2})]),2);
const outside=box([12,12,12]);
const inside={...outside,innerLengthCm:10,innerBreadthCm:10,innerHeightCm:10};
assert.equal(count([unit([11,3,3])],[outside]),1);
assert.throws(()=>count([unit([11,3,3])],[inside]));
for (const [weight,expected] of [[489,500],[490,500],[491,1000]]) {
    const [parcel]=planParcels([{...small,weightGrams:weight}],[cube]);
    assert.equal(parcel.actualWeightGrams,weight+10);
    assert.equal(parcel.chargeableWeightGrams,expected);
}
assert.equal(planParcels([small],[box([20,20,20])])[0].chargeableWeightGrams,2000);
assert.equal(planParcels([small],[box([20,20,20])],{volumetricDivisor:4000})[0].volumetricWeightGrams,2000);
console.log('Rotation, group, separate, catalog, digital, measurement and weight assertions passed');
const heavy=box([10,10,10],{id:'heavy',emptyWeightGrams:120});
const light=box([12,11,10],{id:'light',emptyWeightGrams:20});
const sample=[{...small,weightGrams:400}];
for (const choices of [[heavy,light],[light]]) {
    const [p]=planParcels(sample,choices);
    assert.equal(p.packageId,'light');
    assert.equal(p.chargeableWeightGrams,500);
}
console.log('Two 600 g units, carrier cap 1000 g; planned weights',
    planParcels([{...pair,weightGrams:600}],[cube]).map(p=>p.chargeableWeightGrams),
    'versus two separate',planParcels([{...pair,weightGrams:600,packingMode:'separate'}],[cube]).map(p=>p.chargeableWeightGrams));
for (const value of ['',null]) {
    assert.throws(() => validatePackageProfiles([{...cube,emptyWeightGrams:value}]));
}
// Explicit non-overlapping witness. X, Y and Z coordinates are in cm.
const witnesses=[
    {origin:[0,0,0],size:[4,8,5]},
    {origin:[4,0,0],size:[4,8,5]},
    {origin:[0,0,5],size:[7,7,3]},
];
for(const [i,a] of witnesses.entries()){
    assert(a.origin.every((v,k)=>v>=0 && v+a.size[k]<=10));
    for(const b of witnesses.slice(i+1)){
        assert(a.origin.some((v,k)=>v+a.size[k]<=b.origin[k] || b.origin[k]+b.size[k]<=v));
    }
}
assert.equal(count(witnesses.map((w,i)=>unit(w.size,{productId:String(i)}))),1);
assert.equal(count([unit([4,5,8],{quantity:2}),unit([7,7,3],{productId:'b'})]),1);
assert.equal(count([unit([1.1,5,5],{quantity:3})],[box([3.3,5,5])]),1);
console.log('Three-item and decimal placement assertions passed');
