const jwt=require('jsonwebtoken');
module.exports=(req,res,next)=>{const token=req.cookies?.prologue_token;if(!token)return res.status(401).json({message:'Please sign in first.'});try{req.user=jwt.verify(token,process.env.JWT_SECRET);next();}catch(e){return res.status(401).json({message:'Your session has expired. Please sign in again.'});}};
