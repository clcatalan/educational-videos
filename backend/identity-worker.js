require('./services/serviceStartup').startService(process.env,'identity').catch(()=>{process.stderr.write('Identity service startup failed\n');process.exitCode=1});
