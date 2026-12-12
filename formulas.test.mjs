import assert from 'node:assert/strict';
import {colToIndex,indexToCol,decodeRef,encodeRef,evaluateFormula} from './formulas.js';
assert.equal(indexToCol(0),'A');assert.equal(indexToCol(25),'Z');assert.equal(indexToCol(26),'AA');assert.equal(indexToCol(16383),'XFD');
assert.equal(colToIndex('AA'),26);assert.deepEqual(decodeRef('$AB$12'),{c:27,r:11});assert.equal(encodeRef(11,27),'AB12');
const cells={A1:{v:2},A2:{v:3},A3:{v:5},B1:{f:'=SUM(A1:A3)'},B2:{f:'=AVERAGE(A1:A3)'},B3:{f:'=IF(A1>1,"OK","NO")'},B4:{f:'=ROUND(3.14159,2)'},C1:{f:'=B1*2'},D1:{f:'=SI(A1>1,"sí","no")'},E1:{v:'Uno'},E2:{v:'Dos'},F1:{f:'=VLOOKUP(3,A1:E2,5,FALSE)'},F2:{f:'=COUNT(A1:A4)'},F3:{f:'=COUNTA(A1:A4)'}};
assert.equal(evaluateFormula(cells.B1.f,cells,{current:'B1'}),10);assert.equal(evaluateFormula(cells.B2.f,cells,{current:'B2'}),10/3);assert.equal(evaluateFormula(cells.B3.f,cells,{current:'B3'}),'OK');assert.equal(evaluateFormula(cells.B4.f,cells,{current:'B4'}),3.14);assert.equal(evaluateFormula(cells.C1.f,cells,{current:'C1'}),20);assert.equal(evaluateFormula(cells.D1.f,cells,{current:'D1'}),'sí');assert.equal(evaluateFormula(cells.F1.f,cells,{current:'F1'}),'Dos');assert.equal(evaluateFormula(cells.F2.f,cells,{current:'F2'}),3);assert.equal(evaluateFormula(cells.F3.f,cells,{current:'F3'}),3);
const cyc={A1:{f:'=B1'},B1:{f:'=A1'}};assert.equal(evaluateFormula(cyc.A1.f,cyc,{current:'A1'}),'#CYCLE!');
console.log('OK: pruebas de referencias y fórmulas');
