const test=require("node:test");
const assert=require("node:assert/strict");
const {normalizeDraft,multiplierTenths,toJstLocal,fromJstLocal}=require("../prototypes/ranking-v1/draft-form.cjs");
const initial={name:"Cup",sportType:"baseball",deadline:"2027-01-01T12:00:00+09:00",candidates:["a","b","c","d"].map(id=>({id,label:id,multiplierTenths:10}))};
test("draft input normalizes timezone and preserves candidate IDs",()=>{
 const out=normalizeDraft(initial);
 assert.equal(out.deadline,"2027-01-01T03:00:00.000Z");
 assert.deepEqual(out.config.candidates,initial.candidates);
 const renamed={...initial,candidates:initial.candidates.map(c=>({...c,label:"Team "+c.id}))};
 assert.deepEqual(normalizeDraft(renamed).config.candidates.map(c=>c.id),["a","b","c","d"]);
});
test("draft rejects missing timezone, malformed name/code and duplicate candidates",()=>{
 for(const patch of [{deadline:"2027-01-01T12:00:00"},{name:" Cup"},{sportType:"Baseball"},{candidates:[...initial.candidates.slice(0,3),initial.candidates[0]]}])assert.throws(()=>normalizeDraft({...initial,...patch}));
});
test("multiplier decimal input rejects unsupported precision and bounds",()=>{
 assert.equal(multiplierTenths("0.1"),1);assert.equal(multiplierTenths("100"),1000);assert.equal(multiplierTenths("1.3"),13);
 for(const value of ["0","100.1","1.23","1e1","NaN",""])assert.throws(()=>multiplierTenths(value));
});

test("native deadline input interprets Japan time independent of host timezone",()=>{
 assert.equal(fromJstLocal("2027-01-01T00:15"),"2026-12-31T15:15:00.000Z");
 assert.equal(toJstLocal("2026-12-31T15:15:00Z"),"2027-01-01T00:15:00.000");
 for(const instant of ["2027-01-01T03:00:00.000Z","2027-01-01T03:00:07.123Z","2027-12-31T23:59:59.999Z"]){
  assert.equal(fromJstLocal(toJstLocal(instant)),instant);
 }
 assert.equal(fromJstLocal("2028-02-29T12:30:10.1"),"2028-02-29T03:30:10.100Z");
 for(const invalid of ["","2027-02-29T12:30","2027-01-01T24:00","2027-01-01T12:00Z","2027-01-01T12:00+09:00","0000-01-01T00:00"])assert.throws(()=>fromJstLocal(invalid));
});
