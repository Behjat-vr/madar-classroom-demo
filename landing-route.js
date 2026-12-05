function openClassRoute(){
  if (["#class","#tutor","#journal","#homework"].includes(location.hash)) location.replace("class.html"+location.search+location.hash);
}
openClassRoute();
window.addEventListener("hashchange",openClassRoute);
