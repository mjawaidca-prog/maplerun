
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
export type T4EmployeePdfData={year:number;employerName:string;employeeName:string;employeeAddress:string[];sin:string;province:string;box14:number;box16:number;box16A:number;box18:number;box22:number;box24:number;box26:number;box28:string;box29?:number;box45:number;box55:number;box56:number};
const m=(n?:number)=>n===undefined?"":n.toLocaleString("en-CA",{minimumFractionDigits:2,maximumFractionDigits:2});
const s=StyleSheet.create({
 page:{paddingTop:28,paddingBottom:20,paddingLeft:42,paddingRight:28,fontFamily:"Helvetica",fontSize:6.5,color:"#000"},
 slip:{height:338,flexDirection:"row"},
 prot:{width:16,alignItems:"center",justifyContent:"center"},
 protT:{transform:"rotate(-90deg)",fontSize:9,fontWeight:"bold",width:330,textAlign:"center"},
 main:{flex:1},
 row:{flexDirection:"row"},
 lab:{fontSize:5.6,textAlign:"center",lineHeight:1.15},
 num:{width:17,borderWidth:.8,borderColor:"#000",fontSize:7,textAlign:"center",paddingTop:2,height:15},
 amt:{flex:1,borderWidth:.8,borderColor:"#000",height:15,flexDirection:"row"},
 amtV:{flex:1,textAlign:"right",fontSize:8.5,fontFamily:"Courier",paddingRight:3,paddingTop:2},
 cents:{width:"27%",borderLeftWidth:.8,borderColor:"#000"},
 box:{borderWidth:.9,borderColor:"#000",padding:3},
 dash:{borderTopWidth:1,borderColor:"#000",borderStyle:"dashed",marginVertical:12},
});
function Amt({n,label,value}:{n:string;label:string;value?:string}){
 const [d,c]=value&&value.includes(".")?value.split("."):[value||"",""];
 return <View style={{flex:1,paddingLeft:2}}><Text style={s.lab}>{label}</Text><View style={s.row}><Text style={s.num}>{n}</Text><View style={s.amt}><Text style={s.amtV}>{d}</Text><Text style={[s.cents,{textAlign:"center",fontSize:8.5,fontFamily:"Courier",paddingTop:2}]}>{c}</Text></View></View></View>;
}
function Small({n,label,value}:{n:string;label:string;value?:string}){
 return <View style={{paddingHorizontal:4}}><Text style={s.lab}>{label}</Text><View style={s.row}><Text style={s.num}>{n}</Text><Text style={{width:30,borderWidth:.8,borderColor:"#000",height:15,textAlign:"center",fontSize:9,fontFamily:"Courier",paddingTop:2}}>{value||""}</Text></View></View>;
}
function Slip({d}:{d:T4EmployeePdfData}){
 const ex=(k:string)=>d.box28.toUpperCase().includes(k)?"X":"";
 const right:[string,string,string?][]=[
  ["14","Employment income\nRevenus d'emploi",m(d.box14)],["22","Income tax deducted\nImpôt sur le revenu retenu",m(d.box22)],
  ["16","Employee's CPP contributions—see over\nCotisations de l'employé au RPC—voir au verso",m(d.box16)],["17","Employee's QPP contributions—see over\nCotisations de l'employé au RRQ—voir au verso",undefined],
  ["16A","Employee's second CPP contributions—see over\nDeuxièmes cotisations de l'employé au RPC—voir au verso",m(d.box16A)],["17A","Employee's second QPP contributions—see over\nDeuxièmes cotisations de l'employé au RRQ—voir au verso",undefined],
  ["24","EI insurable earnings\nGains assurables d'AE",m(d.box24)],["26","CPP/QPP pensionable earnings\nGains ouvrant droit à pension—RPC/RRQ",m(d.box26)],
  ["18","Employee's EI premiums\nCotisations de l'employé à l'AE",m(d.box18)],["44","Union dues\nCotisations syndicales",undefined],
  ["20","RPP contributions\nCotisations à un RPA",undefined],["46","Charitable donations\nDons de bienfaisance",undefined],
  ["52","Pension adjustment\nFacteur d'équivalence",undefined],["50","RPP or DPSP registration number\nN° d'agrément d'un RPA ou d'un RPDB",undefined],
  ["55","Employee's PPIP premiums—see over\nCotisations de l'employé au RPAP—voir au verso",d.box55?m(d.box55):undefined],["56","PPIP insurable earnings\nGains assurables du RPAP",d.box56?m(d.box56):undefined]];
 return <View style={s.slip}><View style={s.prot}><Text style={s.protT}>Protected B when completed / Protégé B une fois rempli</Text></View>
 <View style={s.main}>
  <View style={s.row}>
   <View style={[s.box,{width:238,height:56}]}><Text style={{fontSize:6}}>Employer&apos;s name – Nom de l&apos;employeur</Text><Text style={{fontSize:10,marginTop:10}}>{d.employerName}</Text></View>
   <View style={{width:78,paddingLeft:5}}><Text style={{fontSize:6.5}}>Canada Revenue Agency</Text><Text style={{fontSize:6}}>Agence du revenu du Canada</Text><Text style={{marginTop:5}}>Year{"\n"}Année</Text><Text style={{borderWidth:.8,borderColor:"#000",height:17,textAlign:"center",fontSize:10,fontFamily:"Courier",paddingTop:2}}>{d.year}</Text></View>
   <View style={{flex:1}}><Text style={{fontSize:17,fontWeight:"bold",textAlign:"center"}}>T4</Text><Text style={{fontSize:9.5,fontWeight:"bold",textAlign:"center"}}>Statement of Remuneration Paid</Text><Text style={{fontSize:8.5,fontWeight:"bold",textAlign:"center",borderBottomWidth:1.4,borderColor:"#000",paddingBottom:3}}>État de la rémunération payée</Text></View>
  </View>
  <View style={s.row}>
   <View style={{width:238}}>
    <View style={s.row}><Text style={s.num}>54</Text><View style={[s.box,{flex:1,height:30}]}><Text style={{fontSize:5.8}}>Employer&apos;s account number / Numéro de compte de l&apos;employeur</Text></View></View>
    <View style={[s.row,{marginTop:8}]}><View style={{width:148}}><Text style={s.lab}>Social insurance number{"\n"}Numéro d&apos;assurance sociale</Text><View style={s.row}><Text style={s.num}>12</Text><Text style={{flex:1,borderWidth:.8,borderColor:"#000",height:15,fontSize:8.5,fontFamily:"Courier",textAlign:"center",paddingTop:2}}>{d.sin}</Text></View></View>
     <View style={{flex:1,paddingLeft:6}}><Text style={{fontSize:6,fontWeight:"bold",textAlign:"center"}}>Exempt – Exemption</Text><View style={[s.row,{justifyContent:"space-between"}]}>{[["CPP/QPP","RPC/RRQ",ex("CPP")],["EI","AE",ex("EI")],["PPIP","RPAP",ex("PPIP")]].map(([a,b,v])=><View key={a} style={{alignItems:"center"}}><Text style={{fontSize:5.5}}>{a}</Text><Text style={{width:16,height:15,borderWidth:.8,borderColor:"#000",textAlign:"center",fontSize:9}}>{v}</Text><Text style={{fontSize:5.5}}>{b}</Text></View>)}</View><Text style={{fontSize:6,marginTop:-24}}>28</Text></View></View>
    <View style={[s.box,{height:102,marginTop:8}]}><Text style={{fontSize:7,fontWeight:"bold"}}>Employee&apos;s name and address – Nom et adresse de l&apos;employé</Text><Text style={{fontSize:5.2,marginTop:5}}>Last name (in capital letters) – Nom de famille (en lettres moulées)     First name – Prénom     Initial – Initiale</Text><View style={s.row}><Text style={{fontSize:10}}>►</Text><Text style={{flex:1,borderWidth:1,borderColor:"#000",height:17,fontSize:9,padding:3}}>{d.employeeName.toUpperCase()}</Text></View>{d.employeeAddress.map(x=><Text key={x} style={{fontSize:8,marginLeft:14,marginTop:3}}>{x}</Text>)}</View>
   </View>
   <View style={{width:78,paddingTop:2}}>
    <Small n="45" label={"Employer-offered dental benefits\nPrestations dentaires offertes par l'employeur"} value={String(d.box45)}/>
    <View style={{height:10}}/><Small n="10" label={"Province of employment\nProvince d'emploi"} value={d.province}/>
    <View style={{height:10}}/><Small n="29" label={"Employment code\nCode d'emploi"} value={d.box29?String(d.box29):""}/>
   </View>
   <View style={{flex:1}}>{Array.from({length:8},(_,i)=><View key={i} style={s.row}><Amt {...{n:right[2*i][0],label:right[2*i][1],value:right[2*i][2]}}/><Amt {...{n:right[2*i+1][0],label:right[2*i+1][1],value:right[2*i+1][2]}}/></View>)}</View>
  </View>
  <View style={[s.box,{marginTop:6,height:52}]}><View style={s.row}><View style={{width:62}}><Text style={{fontSize:6.5}}>Other information (see over)</Text><Text style={{fontSize:6.5,marginTop:8}}>Autres renseignements (voir au verso)</Text></View>
   <View style={{flex:1}}>{[0,1].map(r=><View key={r} style={[s.row,{marginBottom:4}]}>{[0,1,2].map(c=><View key={c} style={[s.row,{flex:1,paddingLeft:4}]}><View><Text style={s.lab}>Box – Case</Text><Text style={{width:28,height:15,borderWidth:.8,borderColor:"#000"}}> </Text></View><View style={{flex:1,paddingLeft:3}}><Text style={s.lab}>Amount – Montant</Text><View style={s.amt}><Text style={s.amtV}> </Text><Text style={s.cents}> </Text></View></View></View>)}</View>)}</View></View></View>
  <Text style={{fontSize:6,marginTop:2}}>T4 ({String(d.year).slice(2)})</Text>
 </View></View>;
}
export function T4EmployeePdf({data:d}:{data:T4EmployeePdfData}){
 return <Document title={`T4 ${d.year} employee copy`}><Page size="LETTER" orientation="portrait" style={s.page}><Slip d={d}/><View style={s.dash}/><Slip d={d}/></Page></Document>;
}
