import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

// Issue credentials in a private temporary directory. Discard the CA signing
// key before serving the public certificate to any device.
export function certificates(ip) {
  const dir = `Saved/tls/${ip}`;
  mkdirSync(dir, {recursive:true, mode:0o700});
  const leaf = `${dir}/host.pem`, key = `${dir}/host.key`, root = `${dir}/ca.pem`;
  if (![leaf,key,root].every(path => existsSync(path)) ||
      Date.parse(new X509Certificate(readFileSync(leaf)).validTo) <= Date.now()) {
    const work = mkdtempSync(`${dir}/issue-`);
    const run = (...args) => execFileSync('openssl', args, {cwd:work});
    const ec = ['-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-noenc'];
    try {
      run('req','-new','-x509',...ec,'-keyout','signer.key','-out','ca.pem',
        '-sha256','-days','95','-subj',`/CN=Living Room Tennis ${ip}`,
        '-addext','basicConstraints=critical,CA:TRUE,pathlen:0','-addext','keyUsage=critical,keyCertSign');
      run('req','-new',...ec,'-keyout','host.key','-subj',`/CN=${ip}`,'-out','host.csr');
      writeFileSync(`${work}/extensions`, `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:${ip}\n`);
      run('x509','-req','-in','host.csr','-CA','ca.pem','-CAkey','signer.key','-CAcreateserial',
        '-days','90','-sha256','-extfile','extensions','-out','host.pem');
      for (const name of ['ca.pem','host.key','host.pem']) renameSync(`${work}/${name}`,`${dir}/${name}`);
    } finally {
      rmSync(work,{recursive:true,force:true});
    }
  }
  const ca = new X509Certificate(readFileSync(root));
  return {cert:readFileSync(leaf), key:readFileSync(key), der:ca.raw,
    certName:ca.toLegacyObject().subject.CN, fingerprint:ca.fingerprint256};
}
