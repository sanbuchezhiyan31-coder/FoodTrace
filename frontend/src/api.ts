const BASE = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
export const token = () => localStorage.getItem("foodtrace_token");
export async function api(path:string, options:RequestInit={}) {
  const headers:Record<string,string>={"Content-Type":"application/json",...(options.headers as Record<string,string>||{})};
  if(token()) headers.Authorization=`Bearer ${token()}`;
  const response=await fetch(`${BASE}${path}`,{...options,headers});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error || "Request failed");
  return data;
}
