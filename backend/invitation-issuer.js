require('./services/serviceStartup').startService(process.env,'issuer').catch(()=>{process.stderr.write('Invitation service startup failed\n');process.exitCode=1});
